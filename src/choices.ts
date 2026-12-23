export function populateChoices(
  list: HTMLFieldSetElement,
  group: string,
  options: string[],
  selected: string,
  choose: (value: string) => void,
  describe = (value: string) => value,
) {
  list.querySelectorAll('label').forEach((label) => label.remove());
  for (const value of options) {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = group;
    radio.value = value;
    radio.checked = selected === value;
    const check = document.createElement('i');
    check.className = 'icon i-check';
    check.ariaHidden = 'true';
    radio.onchange = () => choose(value);
    const text = document.createElement('span');
    text.textContent = describe(value);
    if (text.textContent !== value) label.title = value;
    label.append(radio, text, check);
    list.append(label);
  }
}
