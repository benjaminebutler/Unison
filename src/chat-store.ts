import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { chatTitle } from './text';
import type { Chat, ChatMessage, TurnRequest } from './chat-types';

export class ChatStore {
  private db: DatabaseSync;
  private save: StatementSync;
  constructor(filename: string) {
    this.db = new DatabaseSync(filename);
    this.db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS chats (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, pinned INTEGER NOT NULL DEFAULT 0,
        model TEXT NOT NULL, thinking TEXT NOT NULL, updated INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY, chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
        role TEXT NOT NULL, content TEXT NOT NULL, reasoning TEXT NOT NULL,
        model TEXT NOT NULL, thinking TEXT NOT NULL, created_at INTEGER NOT NULL,
        status TEXT NOT NULL, error TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX IF NOT EXISTS chat_messages ON messages(chat_id);
      UPDATE messages SET status='stopped' WHERE status='streaming';
    `);
    const columns = this.db.prepare('PRAGMA table_info(messages)').all();
    const add = (table: string, column: string, empty: string) =>
      this.db.exec(
        `ALTER TABLE ${table} ADD COLUMN ${column} TEXT NOT NULL DEFAULT '${empty}'`,
      );
    if (!columns.some((column) => column.name === 'sources'))
      add('messages', 'sources', '[]');
    // Steps, images and speed, which are never searched on their own.
    if (!columns.some((column) => column.name === 'extra'))
      add('messages', 'extra', '{}');
    const chats = this.db.prepare('PRAGMA table_info(chats)').all();
    if (!chats.some((column) => column.name === 'notes')) {
      add('chats', 'notes', '');
      add('chats', 'notes_upto', '');
    }
    this.save = this.db.prepare(
      'UPDATE messages SET content=?,reasoning=?,status=?,error=?,sources=?,extra=? WHERE id=?',
    );
  }
  messages(id: string): ChatMessage[] {
    return this.db
      .prepare(`SELECT id,role,content,reasoning,model,thinking,created_at AS createdAt,status,error,sources,extra
      FROM messages WHERE chat_id=? ORDER BY rowid`)
      .all(id)
      .map(({ extra, ...row }) => ({
        steps: [],
        images: [],
        ...JSON.parse(String(extra)),
        ...row,
        sources: JSON.parse(String(row.sources)),
      })) as unknown as ChatMessage[];
  }
  list(): Chat[] {
    const rows = this.db
      .prepare(
        'SELECT id,title,pinned,model,thinking FROM chats ORDER BY updated ASC',
      )
      .all() as unknown as Chat[];
    return rows.map((row) => ({
      ...row,
      pinned: Boolean(row.pinned),
    }));
  }
  begin(request: TurnRequest): ChatMessage {
    const now = Date.now();
    const title = chatTitle(request.content);
    const assistant: ChatMessage = {
      id: request.assistantId,
      role: 'assistant',
      content: '',
      reasoning: '',
      model: request.model,
      thinking: request.thinking,
      createdAt: now,
      status: 'streaming',
      error: '',
      sources: [],
      steps: [],
      images: [],
    };
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(`INSERT INTO chats(id,title,model,thinking,updated) VALUES(?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET model=excluded.model, thinking=excluded.thinking,updated=excluded.updated`)
        .run(request.chatId, title, request.model, request.thinking, now);
      const insert = this.db.prepare(
        'INSERT INTO messages(id,chat_id,role,content,reasoning,model,thinking,created_at,status,extra) VALUES(?,?,?,?,?,?,?,?,?,?)',
      );
      if (!request.replaces)
        insert.run(
          request.userId,
          request.chatId,
          'user',
          request.content,
          '',
          request.model,
          request.thinking,
          now,
          'complete',
          JSON.stringify({ images: request.images }),
        );
      insert.run(
        assistant.id,
        request.chatId,
        assistant.role,
        '',
        '',
        assistant.model,
        assistant.thinking,
        now,
        'streaming',
        '{}',
      );
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return assistant;
  }
  update(message: ChatMessage) {
    this.save.run(
      message.content,
      message.reasoning,
      message.status,
      message.error,
      JSON.stringify(message.sources),
      JSON.stringify({ steps: message.steps, speed: message.speed }),
      message.id,
    );
  }
  deleteMessage(id: string) {
    this.db.prepare('DELETE FROM messages WHERE id=?').run(id);
  }
  /** Notes that stand in for messages too old to fit in the model's context. */
  memory(id: string) {
    return (this.db
      .prepare('SELECT notes,notes_upto AS upto FROM chats WHERE id=?')
      .get(id) ?? { notes: '', upto: '' }) as { notes: string; upto: string };
  }
  setMemory(id: string, notes: string, upto: string) {
    this.db
      .prepare('UPDATE chats SET notes=?,notes_upto=? WHERE id=?')
      .run(notes, upto, id);
  }
  edit(
    id: string,
    edit: {
      title?: string;
      pinned?: boolean;
      model?: string;
      thinking?: string;
    },
  ) {
    this.db
      .prepare(`UPDATE chats SET title=coalesce(?,title),pinned=coalesce(?,pinned),
      model=coalesce(?,model),thinking=coalesce(?,thinking) WHERE id=?`)
      .run(
        edit.title ?? null,
        edit.pinned === undefined ? null : Number(edit.pinned),
        edit.model ?? null,
        edit.thinking ?? null,
        id,
      );
  }
  /** Chats that have a reply but still carry their first message as a title. */
  unnamed() {
    const first = this.db.prepare(
      'SELECT content FROM messages WHERE chat_id=? AND role=? AND content<>? ORDER BY rowid LIMIT 1',
    );
    return this.list()
      .reverse()
      .flatMap(({ id, title }) => {
        const question = String(first.get(id, 'user', '')?.content ?? '');
        const answer = String(first.get(id, 'assistant', '')?.content ?? '');
        return answer && title === chatTitle(question)
          ? [{ id, title, question, answer }]
          : [];
      });
  }
  /** Replace a title, unless it changed in the meantime. */
  name(id: string, old: string, title: string) {
    return (
      this.db
        .prepare('UPDATE chats SET title=? WHERE id=? AND title=?')
        .run(title, id, old).changes > 0
    );
  }
  delete(id: string) {
    this.db.prepare('DELETE FROM chats WHERE id=?').run(id);
  }
  close() {
    this.db.close();
  }
}
