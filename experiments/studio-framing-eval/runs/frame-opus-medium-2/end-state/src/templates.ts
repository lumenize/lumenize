import type { Season } from './ontology';

/**
 * A few curated recipe templates the app offers. Starting from one copies its words into
 * the person's own recipe; the recipe then only remembers the template's name.
 */
export interface RecipeTemplate {
  slug: string;
  name: string;
  season: Season;
  tips: string;
  recipe: string;
  shoppingList: string[];
  tableSetting: string;
}

export const TEMPLATES: RecipeTemplate[] = [
  {
    slug: 'plum-cake',
    name: 'A simple plum cake',
    season: 'summer',
    tips: 'Use plums that are ripe but still firm, so they hold their shape.\nA little cinnamon in the sugar on top is lovely.\nIt keeps well for a day, so it can be baked the evening before.',
    recipe: '125 g soft butter\n150 g sugar\n2 eggs\n200 g flour\n1 tsp baking powder\nA pinch of salt\n100 ml milk\n600 g plums, halved and stoned\n\nCream the butter and sugar, beat in the eggs, then fold in the flour, baking powder, salt and milk. Spread in a buttered tin, press the plums in close together, skin side down, and sprinkle with sugar. Bake at 180°C for about 45 minutes.',
    shoppingList: ['Plums', 'Butter', 'Eggs', 'Flour', 'Sugar', 'Milk', 'Cinnamon'],
    tableSetting: 'A plain cloth, a jug of cream, and the cake still warm on a wooden board.',
  },
  {
    slug: 'elderflower-cordial',
    name: 'Elderflower cordial',
    season: 'spring',
    tips: 'Pick the flower heads on a dry, sunny morning, when they smell sweetest.\nShake them gently to send the insects home, but do not wash them.',
    recipe: '20 elderflower heads\n1 kg sugar\n1.5 litres water\n2 unwaxed lemons\n50 g citric acid\n\nDissolve the sugar in the water over a gentle heat, then let it cool. Add the flowers, sliced lemons and citric acid. Cover and leave for a day or two, stirring now and then. Strain through muslin into clean bottles.',
    shoppingList: ['Sugar', 'Unwaxed lemons', 'Citric acid', 'Muslin', 'Bottles'],
    tableSetting: 'Tall glasses with ice and a sprig of mint, out in the garden if the weather is kind.',
  },
  {
    slug: 'pumpkin-soup',
    name: 'Roast pumpkin soup',
    season: 'autumn',
    tips: 'Roasting the pumpkin first gives the soup its deep, sweet taste.\nKeep the seeds, toast them and scatter them on top.',
    recipe: '1 kg pumpkin, in chunks\n1 onion\n2 cloves garlic\n1 litre stock\nA little cream\nOlive oil, salt and pepper\n\nRoast the pumpkin with oil, salt and pepper at 200°C until soft and golden. Soften the onion and garlic in a pot, add the pumpkin and stock and simmer for 15 minutes. Blend until smooth and finish with a swirl of cream.',
    shoppingList: ['Pumpkin', 'Onion', 'Garlic', 'Stock', 'Cream', 'Crusty bread'],
    tableSetting: 'Deep bowls, a loaf to tear and share, and candles as the evenings draw in.',
  },
  {
    slug: 'spiced-biscuits',
    name: 'Spiced winter biscuits',
    season: 'winter',
    tips: 'The dough is easier to roll once it has rested in the cold for an hour.\nLittle hands love cutting the shapes.',
    recipe: '350 g flour\n1 tsp bicarbonate of soda\n2 tsp ground ginger\n1 tsp cinnamon\n125 g butter\n175 g brown sugar\n1 egg\n4 tbsp golden syrup\n\nRub the butter into the flour, soda and spices, stir in the sugar, then the egg and syrup to make a dough. Rest it, roll it out, cut shapes and bake at 180°C for 10 to 12 minutes.',
    shoppingList: ['Flour', 'Ground ginger', 'Cinnamon', 'Butter', 'Brown sugar', 'Eggs', 'Golden syrup'],
    tableSetting: 'A tin of biscuits by the fire, a pot of tea, and a ribbon for the ones given away.',
  },
];

export const templateBySlug = (slug: string) => TEMPLATES.find((t) => t.slug === slug);

/** The fields a recipe takes from a template: the person's own copy from here on. */
export function fieldsFromTemplate(t: RecipeTemplate) {
  return {
    fromTemplate: t.name,
    tips: t.tips,
    recipe: t.recipe,
    tableSetting: t.tableSetting,
    shoppingList: t.shoppingList.map((text) => ({ text, done: false })),
  };
}
