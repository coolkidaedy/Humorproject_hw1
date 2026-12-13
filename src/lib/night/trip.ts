type Plan = [RegExp, string, string, string];
const plans: Plan[] = [
  [/grand central|^gct$/i, 'Look up at the ceiling in the main concourse', 'Chrysler Building', 'Grand Central Oyster Bar'],
  [/washington square|^wsp$/i, 'Walk from the arch to the chess tables', 'MacDougal Street & Bleecker Street', "Joe’s Pizza, 7 Carmine Street"],
  [/high ?line/i, 'Start at the Gansevoort Street entrance', 'Little Island', 'Los Tacos No. 1, Chelsea Market'],
  [/rockefeller|30 rock|top of the rock/i, 'Explore the plaza and Channel Gardens', 'St. Patrick’s Cathedral, Fifth Avenue', "Bill’s Bar and Burger, Rockefeller Center"],
  [/brooklyn bridge/i, 'Cross the pedestrian promenade toward Brooklyn', 'Brooklyn Bridge Park, Pier 1', 'Juliana’s Pizza, 19 Old Fulton Street, Brooklyn'],
  [/bryant park|bryant square/i, 'Take a lap around the lawn', 'New York Public Library, Stephen A. Schwarzman Building', 'Los Tacos No. 1, Times Square'],
];

export function tripFor(answer: string) {
  const place = (name:string) => name + ', New York City';
  const route = (params: Record<string,string>) => 'https://www.google.com/maps/dir/?' + new URLSearchParams({api:'1', ...params});
  const transit = route({destination:place(answer),travelmode:'transit'});
  const plan = plans.find(([pattern]) => pattern.test(answer));
  if (!plan) return {transit};
  const [,activity,sight,meal] = plan;
  const origin = /brooklyn bridge/i.test(answer) ? 'Brooklyn Bridge Pedestrian Walkway, Manhattan entrance'
    : /high ?line/i.test(answer) ? 'High Line, Gansevoort Street entrance' : answer;
  const stops = /brooklyn bridge/i.test(answer) ? [answer,sight] : [sight];
  const walk = route({origin:place(origin),waypoints:stops.map(place).join('|'),destination:place(meal),travelmode:'walking'});
  return {activity,sight,meal,walk,transit:route({destination:place(origin),travelmode:'transit'})};
}
