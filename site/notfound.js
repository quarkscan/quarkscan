import { form } from '/ui.js'; import { atom } from '/scene.js'; form();
const A = atom(document.getElementById('stage'), { y: .26, size: .9, split: .0, n: 0, beam: 1 }); setTimeout(() => A.set({ split: .95, pace: 1.6 }), 700);
