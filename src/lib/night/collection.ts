import 'server-only';
import type { Story } from './types';
import { fallbackStoryCase } from './story-case-generator';

const entries = [
  ['The rematch', 'I lost my lunch money to a chess hustler. My date lost hers to the fountain. We agreed to meet under the marble arch for a rematch.','Washington Square Park'],
  ['Freight expectations', 'He said he worked on Wall Street. He meant he walked above the West Side on old freight tracks and answered emails from a bench.','The High Line'],
  ['Thin ice', 'I waved at the crowd like an Olympic skater. They were taking pictures of the Christmas tree behind me. I still took a bow.','Rockefeller Center'],
  ['Halfway home', 'We agreed to meet halfway between our apartments. According to my phone that meant standing above the East River between two stone towers.','Brooklyn Bridge'],
  ['Overdue', 'The library had closed. I pulled two green chairs together on the lawn and read her the only thing I had on me, a parking ticket.','Bryant Park'],
  ['Private conversation', 'I whispered a secret into a tiled corner. A stranger across the arches whispered back that my train had just left.','Grand Central Terminal'],
];

export const collection: Story[] = entries.map(([title, scene, place], index) => ({
  id: 'ec110000-0000-4000-8000-' + String(index+1).padStart(12,'0'),
  alias: 'Editors', title, body: scene + ' We ended up at ' + place + '.',
  mine:false, votes:0, voted:false, day:'', playable:true, editorial:true
}));

export function editorialCase(id: string) {
  const story = collection.find(item => item.id === id);
  return story && { ...fallbackStoryCase(story), storyId:id, storyTitle:story.title, author:story.alias };
}
