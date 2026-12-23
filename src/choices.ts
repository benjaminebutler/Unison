export function populateChoices(
  list: HTMLFieldSetElement,
  group: string,
  options: string[],
  selected: string,
  choose: (value: string) => void,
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
    label.append(radio, value, check);
    list.append(label);
  }
}
