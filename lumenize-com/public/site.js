// Studio's tabs: each shows a picture of the app as one person sees it.
const byId = (id) => document.getElementById(id);
const people = ['me', 'betty', 'charlie'];
const show = (who) => {
  for (const person of people) {
    byId('t-' + person).setAttribute('aria-selected', String(person === who));
    byId('v-' + person).hidden = person !== who;
  }
  byId('hint').hidden = who === 'charlie';
};
for (const person of people) byId('t-' + person).addEventListener('click', () => show(person));

// Sharing: Bob can open a list only after Alice shares it with him.
const bobs = [...byId('bob').children];
const nothing = bobs.pop();
byId('alice').addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const list = bobs[Number(button.dataset.i)];
  list.hidden = !list.hidden;
  button.setAttribute('aria-pressed', String(!list.hidden));
  button.textContent = list.hidden ? 'Share' : 'Shared';
  nothing.hidden = bobs.some((shared) => !shared.hidden);
});
