export const FIRE = 0, WATER = 1, AIR = 2, BOLT = 3, COSMOS = 4;

// light : couleur linéaire de la lumière projetée sur l'image webcam.
// dye   : canal du fluide alimenté (r feu, g eau, b brume, a nébuleuse).
export const ELEMENTS = [
  { name: 'Feu',    css: '#ff7a35', light: [1.0, 0.36, 0.08], dye: [1, 0, 0, 0] },
  { name: 'Eau',    css: '#3fb4ff', light: [0.10, 0.50, 1.0], dye: [0, 1, 0, 0] },
  { name: 'Air',    css: '#bff3df', light: [0.55, 0.90, 0.78], dye: [0, 0, 1, 0] },
  { name: 'Foudre', css: '#9a97ff', light: [0.42, 0.42, 1.0], dye: [0, 0, 0.12, 0] },
  { name: 'Cosmos', css: '#ff6fae', light: [1.0, 0.28, 0.55], dye: [0, 0, 0, 1] },
];

export const FORMS = ['Papillon', 'Galaxie', 'Hypercube', 'Hélice', 'Nœud infini'];
