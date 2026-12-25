/** Display label for a thinking mode; the modes come from the model itself. */
export type ThinkingLevel = string;
export type ThinkingValue = boolean | string;
export type Model = {
  name: string;
  size: number;
  family: string;
  quantization: string;
  parameters: string;
};
export type ModelInfo = {
  thinking: { label: ThinkingLevel; value: ThinkingValue }[];
  defaultThinking: ThinkingLevel;
  tools: boolean;
  vision: boolean;
  contextLength: number;
};
export type Source = { title: string; url: string };
/** A picture found on the web, saved with the reply that shows it. */
export type Picture = {
  title: string;
  /** The web page it comes from. */
  page: string;
  /** The picture itself, as a data URL. */
  source: string;
};
/** A file the model made for the user. */
export type MadeFile = {
  name: string;
  path: string;
  size: number;
  /** Known for PDFs, so the model can tell when one came out too long. */
  pages?: number;
  /** What it was made from, so the model can change it later. */
  text: string;
};
export type QuizQuestion = {
  question: string;
  options: string[];
  /** Index of the right option. */
  answer: number;
  hint: string;
  explanation: string;
};
export type Quiz = {
  title: string;
  questions: QuizQuestion[];
  /** The option the user chose for each question, or null. */
  answers: (number | null)[];
};
/** How much of what the model can read at once a reply took up. */
export type ContextUse = { used: number; size: number };
/** Something the model did on the way to its answer. */
export type Step = {
  kind: 'search' | 'picture' | 'file' | 'quiz' | 'skill' | 'tool' | 'note';
  label: string;
  failed: boolean;
};
/** A plugin action waiting for the user's decision. */
export type Approval = {
  id: string;
  server: string;
  tool: string;
  input: string;
};
export type ApprovalAnswer = 'once' | 'always' | 'deny';
export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning: string;
  model: string;
  thinking: ThinkingLevel;
  createdAt: number;
  status: 'complete' | 'streaming' | 'stopped' | 'error';
  error: string;
  sources: Source[];
  steps: Step[];
  /** Data URLs of images sent with the message. */
  images: string[];
  /** Pictures from the web shown with a reply. */
  pictures?: Picture[];
  files?: MadeFile[];
  quiz?: Quiz;
  /** Tokens written per second. */
  speed?: number;
  context?: ContextUse;
};
/** Where a chat that was handed off came from. */
export type Handoff = { title: string; model: string; brief: string };
export type Chat = {
  id: string;
  title: string;
  pinned: boolean;
  model: string;
  thinking: ThinkingLevel;
  handoff?: Handoff;
};
export type SearchProvider = 'Automatic' | 'DuckDuckGo' | 'Bing' | 'Wikipedia';
export type TurnRequest = {
  chatId: string;
  userId: string;
  assistantId: string;
  content: string;
  model: string;
  thinking: ThinkingLevel;
  images: string[];
  /** The user's standing instructions. */
  instructions: string;
  /** Provider to use when web search is on. */
  web?: SearchProvider;
  /** The reply this one takes the place of, when trying again. */
  replaces?: string;
};
/** Only the text added since the previous update is sent. */
export type StreamUpdate = {
  chatId: string;
  id: string;
  content: string;
  reasoning: string;
  activity: string;
  approval?: Approval;
  sources: Source[];
  steps: Step[];
  /** Sent only when there are new ones, because they are large. */
  pictures?: Picture[];
  files?: MadeFile[];
  quiz?: Quiz;
};
export type Hardware = {
  gpu: string;
  vram: number;
  /** The GPU uses the PC's own memory, as on Apple chips. */
  sharedMemory: boolean;
  ram: number;
  cpu: string;
  threads: number;
  freeDisk: number;
};
export type SkillDraft = {
  name: string;
  description: string;
  instructions: string;
};
export type Skill = SkillDraft & { id: string; enabled: boolean };
export type McpServer = {
  name: string;
  target: string;
  enabled: boolean;
  state: 'off' | 'connecting' | 'ready' | 'error';
  error: string;
  tools: { name: string; description: string; allowed: boolean }[];
};
export type McpConfig = {
  name: string;
  /** A command to run, or the web address of an online server. */
  target: string;
  /** Environment variables, or headers for an online server. */
  variables: Record<string, string>;
};
export type CatalogSort = 'Trending' | 'Most downloaded' | 'Newest';
export type Status = { ollama: string; loaded: string[] };
export type CatalogSource = 'Hugging Face' | 'Ollama';
export type CatalogModel = {
  source: CatalogSource;
  id: string;
  page: string;
  detail: string;
  /** Approximate size of a 4-bit download in bytes, or 0 when unknown. */
  estimate: number;
};
export type DownloadOption = {
  /** Name understood by `ollama pull`. */
  name: string;
  label: string;
  note: string;
  size: number;
};
export type Download = {
  name: string;
  state: 'active' | 'done' | 'error';
  status: string;
  completed: number;
  total: number;
};
export interface ChatApi {
  models(): Promise<Model[]>;
  modelInfo(name: string): Promise<ModelInfo>;
  warmModel(name: string): Promise<void>;
  deleteModel(name: string): Promise<void>;
  searchCatalog(
    source: CatalogSource,
    query: string,
    sort: CatalogSort,
    limit: number,
  ): Promise<CatalogModel[]>;
  hardware(): Promise<Hardware>;
  status(): Promise<Status>;
  skills(): Promise<Skill[]>;
  saveSkill(id: string | undefined, draft: SkillDraft): Promise<void>;
  enableSkill(id: string, enabled: boolean): Promise<void>;
  deleteSkill(id: string): Promise<void>;
  importSkill(): Promise<boolean>;
  openSkills(): Promise<void>;
  mcpServers(): Promise<McpServer[]>;
  addMcp(config: McpConfig): Promise<void>;
  enableMcp(name: string, enabled: boolean): Promise<void>;
  allowMcpTool(name: string, tool: string, allowed: boolean): Promise<void>;
  retryMcp(name: string): Promise<void>;
  removeMcp(name: string): Promise<void>;
  onMcp(listener: (servers: McpServer[]) => void): () => void;
  answerApproval(id: string, answer: ApprovalAnswer): Promise<void>;
  downloadOptions(source: CatalogSource, id: string): Promise<DownloadOption[]>;
  download(name: string): Promise<void>;
  cancelDownload(name: string): Promise<void>;
  downloads(): Promise<Download[]>;
  onDownloads(listener: (downloads: Download[]) => void): () => void;
  openLink(url: string): Promise<void>;
  listChats(): Promise<Chat[]>;
  messages(id: string): Promise<ChatMessage[]>;
  editChat(
    id: string,
    edit: {
      title?: string;
      pinned?: boolean;
      model?: string;
      thinking?: ThinkingLevel;
    },
  ): Promise<void>;
  deleteChat(id: string): Promise<void>;
  /** Copy a chat up to and including a message into a new one. */
  branchChat(id: string, messageId: string): Promise<Chat>;
  /** Have the chat's model write down what another model needs to go on. */
  writeBrief(id: string, model: string): Promise<string>;
  stopBrief(id: string): Promise<void>;
  onBrief(listener: (brief: { id: string; text: string }) => void): () => void;
  /** Start a new chat that knows the brief. */
  startHandoff(
    id: string,
    brief: string,
    model: string,
    thinking: ThinkingLevel,
  ): Promise<Chat>;
  /** Open a file a model made, or show it in its folder. */
  openFile(path: string): Promise<void>;
  showFile(path: string): Promise<void>;
  /**
   * Save text or a picture where the user chooses. False if they cancel.
   * Text becomes a PDF, Word document and so on, unless one kind is given.
   */
  saveText(name: string, text: string, kind?: string): Promise<boolean>;
  savePicture(name: string, source: string): Promise<boolean>;
  /** Remember the answers given to the quiz in a reply. */
  answerQuiz(messageId: string, answers: Quiz['answers']): Promise<void>;
  generate(request: TurnRequest): Promise<ChatMessage>;
  stop(chatId: string): Promise<void>;
  /** Called when a chat gets its short title. */
  onTitle(listener: (chat: { id: string; title: string }) => void): () => void;
  onStream(listener: (update: StreamUpdate) => void): () => void;
}
