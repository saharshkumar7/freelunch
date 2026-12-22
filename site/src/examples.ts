const files = import.meta.glob('../../examples/*.lunch', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const order: [string, string][] = [
  ['corner-coffee', 'Coffee points'],
  ['refer-a-friend', 'Refer a friend'],
  ['gift-card-bonus', 'Gift card bonus'],
  ['blacksmith', 'Game blacksmith'],
  ['us-mint-coins', 'US Mint, 2011'],
  ['fair-cafe', 'Fair cafe'],
];

export interface Example {
  id: string;
  label: string;
  source: string;
}

export const examples: Example[] = order.map(([id, label]) => ({
  id,
  label,
  source: files[`../../examples/${id}.lunch`] ?? '',
}));
