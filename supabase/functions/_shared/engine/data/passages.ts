// Short explanatory passages for spoken recall (Kinetrix original summaries of standard knowledge).
// Each idea lists acceptable phrases; an explanation earns the idea if it uses any of them.
export interface Passage { title: string; text: string; ideas: string[][] }

export const PASSAGES: Passage[] = [
  {
    title: 'Why the sky is blue',
    text: 'Sunlight contains all colours. As it passes through the air, it bumps into tiny gas molecules that scatter it in every direction. Short wavelengths, at the blue end of the spectrum, are scattered far more strongly than long red wavelengths. So when you look at any part of the sky away from the Sun, you mostly see scattered blue light. At sunrise and sunset the light travels through much more air, most of the blue is scattered away before it reaches you, and the remaining light looks orange and red.',
    ideas: [['all colours', 'all colors', 'white light', 'every colour', 'every color'], ['scatter', 'scattered', 'scattering'], ['molecules', 'gas', 'air particles'], ['short wavelength', 'shorter wavelength', 'blue light scatters more', 'blue scatters more', 'blue is scattered more'], ['sunset', 'sunrise'], ['more air', 'longer path', 'further through', 'through more atmosphere', 'farther through']],
  },
  {
    title: 'How vaccines work',
    text: 'A vaccine trains the immune system without causing the disease. It contains a harmless piece or weakened form of a germ, or instructions to make one of its proteins. The immune system reacts to it by making antibodies and memory cells that recognise that specific germ. If the real germ arrives later, the memory cells respond much faster and stronger, often stopping the infection before it makes you ill. When enough people are immune, the germ struggles to spread, which also protects people who cannot be vaccinated.',
    ideas: [['immune system', 'immunity'], ['harmless', 'weakened', 'inactive', 'piece of the germ', 'protein'], ['antibodies', 'antibody'], ['memory cells', 'memory', 'remember'], ['faster', 'quicker', 'stronger response'], ['herd immunity', 'cannot be vaccinated', 'can t be vaccinated', 'protects others', 'struggles to spread', 'harder to spread']],
  },
  {
    title: 'Why we have seasons',
    text: "Earth's axis is tilted by about 23 degrees compared with its path around the Sun. For part of the year, one hemisphere leans towards the Sun. Sunlight there arrives more directly, so each square metre receives more energy, and days are longer. That hemisphere has summer. Six months later it leans away: sunlight arrives at a low angle, spreads over a larger area and days are short, giving winter. Seasons are not caused by Earth's distance from the Sun; Earth is actually closest to the Sun in early January.",
    ideas: [['tilt', 'tilted', 'axis'], ['leans towards', 'towards the sun', 'toward the sun', 'leans toward'], ['more directly', 'direct', 'angle', 'more energy'], ['longer days', 'days are longer', 'day length', 'longer daylight'], ['not distance', 'not because of distance', 'not the distance', 'closest in january', 'closest to the sun in january'], ['opposite', 'other hemisphere', 'six months']],
  },
  {
    title: 'How interest compounds',
    text: 'Simple interest is paid only on the money you first put in. Compound interest is also paid on interest you have already earned, so the balance grows on a growing base. With 10 percent a year, 100 becomes 110 after one year and 121 after two, because the second year pays interest on 110. Over long periods the difference becomes large: the money roughly doubles every seven years at 10 percent. The same effect works against you on debts, where unpaid interest is added to what you owe.',
    ideas: [['simple interest', 'only on the original', 'only on the money you put in'], ['interest on interest', 'already earned', 'growing base'], ['121', '110'], ['doubles', 'double'], ['seven years', '7 years', 'rule of 72', 'long periods', 'over time'], ['debt', 'debts', 'loan', 'what you owe']],
  },
  {
    title: 'Why ice floats',
    text: 'Most substances are denser as solids than as liquids, so their solids sink. Water is unusual. When it freezes, its molecules lock into an open hexagonal pattern held by hydrogen bonds, which takes up more space than liquid water. Ice is therefore about nine percent less dense than water and floats. This matters for life: lakes freeze from the top down, and the floating ice insulates the water below, so fish can survive the winter.',
    ideas: [['denser', 'density', 'less dense'], ['unusual', 'most substances', 'most solids sink'], ['hydrogen bond', 'hydrogen bonds'], ['open', 'hexagonal', 'more space', 'expands', 'spread out'], ['top down', 'freeze from the top', 'surface freezes'], ['insulate', 'insulates', 'fish survive', 'life survives', 'protects the water']],
  },
  {
    title: 'How a refrigerator cools',
    text: 'A fridge moves heat out rather than making cold. A fluid called a refrigerant circulates in a closed loop. Inside the fridge it evaporates at low pressure, and evaporating absorbs heat from the food compartment. A compressor then squeezes the vapour, which raises its pressure and temperature. In the coils at the back it releases that heat into the room and condenses back into a liquid. An expansion valve lowers the pressure again and the cycle repeats. That is why the back of a fridge feels warm.',
    ideas: [['moves heat', 'removes heat', 'pumps heat', 'heat out'], ['refrigerant'], ['evaporate', 'evaporates', 'evaporating', 'evaporation'], ['compressor', 'compress', 'compresses', 'squeezes'], ['condense', 'condenses', 'releases heat', 'coils at the back', 'back is warm', 'back feels warm'], ['expansion valve', 'lowers the pressure', 'low pressure', 'cycle repeats', 'loop']],
  },
];
