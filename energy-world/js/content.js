// Words and numbers. `mix` is the column in data/mix.json; `fuel` the code in data/plants.csv.
// co2: median life-cycle g CO2e per kWh, IPCC AR5 WGIII Annex III (oil: Our World in Data / UNECE).
export const SOURCES = [
  { id: 'solar', name: 'Solar', color: '#ffd54a', fuel: 6, mix: 6, co2: 48, primary: null, line: 'Sunlight knocks electrons loose in silicon. Nothing burns and nothing spins.' },
  { id: 'wind', name: 'Wind', color: '#8cf0ff', fuel: 5, mix: 5, co2: 11, primary: null, line: 'Moving air turns three long blades, and the blades turn a generator.' },
  { id: 'hydro', name: 'Hydro', color: '#4a93ff', fuel: 4, mix: 4, co2: 24, primary: 2.7, line: 'Water held high behind a dam falls through a turbine on its way to the river.' },
  { id: 'nuclear', name: 'Nuclear', color: '#5dffb0', fuel: 3, mix: 3, co2: 12, primary: 5.2, line: 'Splitting uranium atoms heats water. The steam does the rest.' },
  { id: 'coal', name: 'Coal', color: '#ff7a3c', fuel: 0, mix: 0, co2: 820, primary: 27.6, line: 'Rock from ancient swamps is ground to powder and burned to boil water.' },
  { id: 'gas', name: 'Gas', color: '#b48cff', fuel: 1, mix: 1, co2: 490, primary: 25.1, line: 'A jet engine bolted to the ground, with a second turbine living off its exhaust.' },
  { id: 'oil', name: 'Oil', color: '#ff5fa8', fuel: 2, mix: 2, co2: 720, primary: 33.5, line: 'The largest source of energy overall, but it moves vehicles far more than it makes electricity.' },
  { id: 'geothermal', name: 'Geothermal', color: '#ff4a40', fuel: 8, mix: 8, co2: 38, primary: null, line: 'Hot rock below the surface heats water into steam, day and night.', mixNote: 'Counted together with tidal and wave power.' },
  { id: 'bioenergy', name: 'Bioenergy', color: '#a4e04a', fuel: 7, mix: 7, co2: 230, primary: null, line: 'Crops, wood and waste hold recent sunlight. Digesting or burning them lets it out.' },
];
// Main export routes for each fuel. Schematic: they show who supplies whom, not ship tracks or volumes.
const G = { gulf: [26.5, 51], qatar: [25.9, 51.5], china: [31, 121], japan: [35, 139], india: [21, 72], korea: [36, 129], europe: [51.9, 4.4], russiaW: [60, 29], russiaE: [43, 133], siberia: [66, 76], usgulf: [29, -94], brazil: [-23, -43], wafrica: [4, 6], australiaE: [-23, 151], australiaW: [-20.6, 117], indonesia: [-1, 117], safrica: [-29, 32], colombia: [11, -74], norway: [60, 5], uk: [54, 0], germany: [53.5, 8], canada: [56, -111], uschi: [41, -88], kazakh: [45, 68], uscoast: [37, -76], uranCa: [57, -105], namibia: [-22.5, 15], france: [47, 2], pelletsUS: [32, -81], algeria: [33, 3], italy: [42, 12], guyana: [7, -58] };
export const ROUTES = {
  oil: ['gulf-china', 'gulf-india', 'gulf-japan', 'gulf-korea', 'russiaE-china', 'russiaW-india', 'usgulf-europe', 'canada-uschi', 'wafrica-europe', 'brazil-china', 'norway-europe', 'guyana-europe'],
  gas: ['qatar-china', 'qatar-india', 'qatar-korea', 'usgulf-europe', 'usgulf-japan', 'australiaW-japan', 'australiaW-china', 'siberia-china', 'norway-germany', 'algeria-italy'],
  coal: ['indonesia-china', 'indonesia-india', 'australiaE-japan', 'australiaE-india', 'australiaE-korea', 'russiaE-china', 'safrica-india', 'colombia-europe', 'uscoast-europe'],
  nuclear: ['kazakh-china', 'kazakh-russiaW', 'kazakh-france', 'uranCa-uscoast', 'uranCa-europe', 'namibia-china'],
  bioenergy: ['pelletsUS-uk', 'pelletsUS-europe'],
};
export const route = s => s.split('-').map(k => G[k]);
export const SOURCING = {
  solar: 'The fuel arrives everywhere for free. The panels mostly come from China, which makes over 80% of them at every stage of production.',
  wind: 'Best over open sea, plains and mountain passes. The lights cluster around the North Sea, the US Great Plains and northern China.',
  hydro: 'Needs height and rain, so it follows mountain rivers: the Yangtze, the Paraná, the Columbia, the rivers of Norway and Quebec.',
  nuclear: 'Kazakhstan, Canada and Namibia mine most of the uranium. Arcs show the main routes from mine to user.',
  coal: 'Most coal is burned in the country that dug it up. Indonesia and Australia lead what is shipped.',
  gas: 'Moves by pipeline, or chilled to about -162 °C and shipped as a liquid. The US, Qatar and Australia ship the most.',
  oil: 'Roughly a fifth of the world’s oil use has passed through one strait, Hormuz, at the mouth of the Persian Gulf.',
  geothermal: 'Clusters where tectonic plates meet: Indonesia, the Philippines, Turkey, Kenya, Iceland, New Zealand, the US west.',
  bioenergy: 'Mostly local crops, wood and waste. Wood pellets also cross the Atlantic from the US southeast to Britain and Europe.',
};
