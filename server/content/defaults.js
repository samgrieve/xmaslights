// Default content for new tours. Admins can change categories and bingo
// squares per tour from the admin screens.

export const POINTS = {
  rating: 2, // for scoring a stop
  bingoLine: 10, // each completed row, column or diagonal
  bingoFirst: 5, // first player on the tour to get a line
  bingoBlackout: 25, // every square marked
  taskDone: 5, // completing a stop challenge
  guessWin: 10, // closest guess at a stop
  guessExact: 5, // extra for getting it exactly right
  triviaCorrect: 3, // each correct trivia answer
};

export const DEFAULT_CATEGORIES = [
  { key: 'sparkle', emoji: '✨', label: 'Sparkle', hint: 'How bright and dazzling is it?' },
  { key: 'creativity', emoji: '🎨', label: 'Creativity', hint: 'Clever, unusual or funny ideas?' },
  { key: 'wow', emoji: '🤩', label: 'Wow factor', hint: 'How big was your jaw-drop?' },
  { key: 'festive', emoji: '🎄', label: 'Festive spirit', hint: 'How Christmassy does it feel?' },
];

export const DEFAULT_BINGO_ITEMS = [
  'Inflatable snowman',
  'Light-up reindeer',
  'Santa on the roof',
  'Nativity scene',
  'Candy cane lights',
  'All-blue lights',
  'Laser or projector lights',
  'Lights that move to music',
  'Giant inflatable Santa',
  'Penguin',
  'Polar bear',
  'Gingerbread person',
  'Icicle lights',
  'Wreath on a door',
  'Tree lit up in a window',
  'Star on top of a tree',
  'Sleigh',
  'Elf',
  'Grinch',
  'Countdown-to-Christmas sign',
  '"Merry Christmas" sign',
  'Inflatable snow globe',
  'Toy soldier or nutcracker',
  'Rainbow flashing lights',
  'Light-up presents',
  'Angel',
  'Light tunnel or archway',
  'Moving figure',
  'Charity collection box',
  'Light-up train',
  'Fake snow or snow machine',
  'Santa stuck in a chimney',
  'Car or van covered in lights',
  'Dog in a Christmas outfit',
  'Someone in a Santa hat',
  'Purple lights',
  'Inflatable dinosaur',
  'Character from a film',
  'Bells',
  'Candles in a window',
  'Spiral light tree',
  'Letters-to-Santa postbox',
  'Lit-up stars hanging down',
  'Inflatable on a roof',
  'House name in lights',
  'Hot chocolate in hand',
];

export const SPOT_ITEMS = [
  { key: 'reindeer', emoji: '🦌', label: 'Reindeer' },
  { key: 'snowman', emoji: '⛄', label: 'Snowmen' },
  { key: 'santa', emoji: '🎅', label: 'Santas' },
  { key: 'penguin', emoji: '🐧', label: 'Penguins' },
  { key: 'star', emoji: '⭐', label: 'Stars' },
  { key: 'inflatable', emoji: '🎈', label: 'Inflatables' },
];

export const TASK_CHALLENGES = [
  '📸 Take a family selfie with the display behind you',
  '🎤 Sing one line of a Christmas song — loudly!',
  '🦌 Do your best reindeer impression',
  '🔍 Find something in the display that is blue',
  '🕵️ Spot something that doesn\'t belong in a Christmas display',
  '🌟 Point to the highest light in the display',
  '🤖 Do a robot dance to the lights for 10 seconds',
  '🎅 Say "Ho ho ho!" in your deepest Santa voice',
  '🏷️ Make up a name for this display',
  '🎁 Describe this display in exactly three words',
  '🧊 Freeze like a snowman for 15 seconds — no giggling!',
  '🌈 Name every colour of light you can see',
  '👀 Find a light that is broken or blinking out of time',
  '🧝 Invent a job for an elf who lives in this display',
  '🎶 Hum a Christmas tune and make everyone guess it',
  '✋ Wave and say "Merry Christmas!" to the display',
  '🖼️ Strike a pose that matches one of the decorations',
  '🗣️ Say "Rudolph the red-nosed reindeer" five times fast',
  '🔤 Find something in the display starting with the first letter of your name',
  '🙌 Give the display a round of applause',
];

export const GUESS_CHALLENGES = [
  'How many inflatables are in this display?',
  'How many reindeer can you count?',
  'How many Santas are in this display?',
  'How many snowmen can you find?',
  'How many stars can you count?',
  'How many candy canes can you spot?',
  'How many windows have lights in them?',
  'How many trees are lit up here?',
  'How many different colours of light can you see?',
  'How many people (not counting us) are looking at this display?',
  'How many cars will drive past in the next 2 minutes?',
  'How many animals (real or decorations) can you see?',
];

export const AVATARS = [
  '🎅', '🤶', '🧑‍🎄', '🧝', '🧝‍♀️', '🦌', '⛄', '☃️', '🐧', '🐻‍❄️', '🎄', '⭐',
  '🌟', '❄️', '🎁', '🔔', '🕯️', '🍪', '🥛', '🍬', '🍭', '🧦', '🧣', '🧤',
  '🛷', '🎿', '⛸️', '🦊', '🐶', '🐱', '🦉', '🐰', '🦄', '🐲', '🚂', '🚀',
];

export const COLORS = [
  '#e63946', '#f4a261', '#ffd166', '#06d6a0', '#2a9d8f', '#4cc9f0',
  '#4361ee', '#9b5de5', '#f15bb5', '#ffffff',
];
