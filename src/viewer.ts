import { button, icon, iconButton } from './models-page';
import { errorText, fileSize } from './studio-data';
import type { MadeFile, Picture } from './chat-types';

/** Turn a saved picture back into a file, so it can be attached again. */
export async function pictureFile(source: string, title: string) {
  const blob = await (await fetch(source)).blob();
  const kind = blob.type.split('/')[1] ?? 'jpeg';
  return new File([blob], title.slice(0, 60) + '.' + kind, { type: blob.type });
}

/** Show a picture large, with what can be done with it. */
export function viewPicture(
  picture: Picture,
  attach?: (file: File) => void,
): void {
  const dialog = document.createElement('dialog');
  dialog.className = 'viewer';
  dialog.ariaLabel = picture.title;
  const image = document.createElement('img');
  image.src = picture.source;
  image.alt = picture.title;
  const title = document.createElement('p');
  title.textContent = picture.title;
  title.setAttribute('role', 'status');
  const footer = document.createElement('footer');
  if (picture.page)
    footer.append(
      button(
        'Open web page',
        () => void window.unisonChat.openLink(picture.page),
      ),
    );
  if (attach)
    footer.append(
      button('Ask about it', () => {
        void pictureFile(picture.source, picture.title).then(attach);
        dialog.close();
      }),
    );
  footer.append(
    button('Save', () => {
      window.unisonChat.savePicture(picture.title, picture.source).then(
        (saved) => {
          if (saved) title.textContent = 'Picture saved';
        },
        (error) => {
          title.textContent = errorText(error);
        },
      );
    }),
    button('Close', () => dialog.close()),
  );
  dialog.append(image, title, footer);
  // A click beside the picture closes it, like Escape does.
  dialog.onclick = (event) => {
    if (event.target === dialog) dialog.close();
  };
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}

/** A file the model made. Clicking it opens it. */
export function fileCard(file: MadeFile, failed: (message: string) => void) {
  const card = document.createElement('div');
  card.className = 'made-file';
  const run = (action: Promise<void>) =>
    void action.catch((error) => failed(errorText(error)));
  const open = button('', () => run(window.unisonChat.openFile(file.path)));
  open.title = 'Open ' + file.name;
  const text = document.createElement('span');
  const name = document.createElement('strong');
  name.textContent = file.name;
  const detail = document.createElement('small');
  detail.textContent = [
    file.name.split('.').at(-1)!.toUpperCase(),
    fileSize(file.size),
  ].join(' · ');
  text.append(name, detail);
  open.append(icon('file-text'), text);
  card.append(
    open,
    iconButton('folder', 'Show in folder', () =>
      run(window.unisonChat.showFile(file.path)),
    ),
  );
  return card;
}

/** Pictures in a message. Each one opens large when clicked. */
export function pictureGrid(
  pictures: Picture[],
  attach?: (file: File) => void,
) {
  const grid = document.createElement('div');
  grid.className = 'pictures';
  for (const picture of pictures) {
    const open = button('', () => viewPicture(picture, attach));
    open.title = picture.title;
    open.ariaLabel = 'Open picture: ' + picture.title;
    const image = document.createElement('img');
    image.src = picture.source;
    image.alt = picture.title;
    // Don't leave a broken frame if a site sent damaged data.
    image.onerror = () => open.remove();
    open.append(image);
    if (picture.page) {
      const site = document.createElement('small');
      site.textContent = new URL(picture.page).hostname.replace(/^www\./, '');
      open.append(site);
    }
    grid.append(open);
  }
  return grid;
}
