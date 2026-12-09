// Only foods commonly offered unheated have a second option in the preference picker.
export const rawFoods = {
  tomato: true, onion: true, cucumber: true, daikon: true, cabbage: true,
  lettuce: true, celery: true, pepperGreen: true, carrot: true, scallion: true,
  ginger: true, garlic: true, shiso: true, myoga: true, bonito: 'かつお',
  salmon: '鮭', squid: true, egg: true, apple: true, banana: true, mizuna: true,
  paprika: true, turnip: true, basil: 'バジル', mitsuba: true, mandarin: true, yam: true, strawberry: true,
  coriander: true, redOnion: true, pineapple: true,
  avocado: true, watercress: true, arugula: true, freshWasabi: true, fig: true, persimmon: true, parsley: true,
};

// These preferences also apply to explicitly named ingredients in family recipes.
export const extraRawFoods = {
  tomato: [{ label:'ミニトマト',aliases:['プチトマト'] }],
  tuna: [{ label:'まぐろ',aliases:['マグロ','鮪'] }],
  octopus: [{ label:'たこ',aliases:['タコ','蛸'] }],
};
