/**
 * The demo world: Willow Brook Wood, a neglected 3.5 acre wood being brought back. Everyone in it is invented.
 * `t` supplies dates relative to the day of seeding, so the wood is always in the middle of things.
 */

const lines = (...l) => l.join('\n');

// ---------------------------------------------------------------- notes
// [id, daysAgoMade, daysAgoEdited, title, body, extra]

export function notes(t) {
  const d = (k) => t.pretty(t.day(k));
  return [
    ['home', 40, 1, 'Willow Brook Wood', lines(
      'Three and a half acres of old wood between the lane and the brook. Left alone for twenty years: bramble in the glade, hazel gone leggy, ash dieback along the top bank. **This is where the plan lives.**',
      '', '![Map of the wood](/Pictures/Wood-map.png)', '',
      '## Around the wood',
      '- [[The Grandmother oak]] and the old oak wood',
      '- [[Coppicing the hazel]] in coupes A and B',
      '- [[Ash dieback survey]] for the glade',
      '- [[Leaky dams on the brook]]',
      '- [[Orchard notes]] for the six old apple trees and the pear',
      '', '## This winter',
      '- [x] Walk the boundary with June',
      '- [x] Clear bramble from the glade',
      '- [ ] Plant 240 trees, see [[Winter planting plan]]',
      '- [ ] Fit [[Tree guards]] before the deer find them',
      '- [ ] Send the [[Woodland grant notes|grant claim]]',
      '', 'See also the [[Wildlife log]] and [[Ideas for spring]].',
      '', '#woodland #plan',
    ), { pinned: true }],
    ['planting', 24, 0, 'Winter planting plan', lines(
      'Bare-root season lasts until the buds break, so everything goes in by early March. Trees from the [[Cwm Nursery order]].',
      '', '| Species | Number | Where | Spacing |', '|---|---|---|---|',
      '| Sessile oak | 30 | Glade, north side | 3 m |', '| Hazel | 60 | Coppice gaps | 1.5 m |', '| Hawthorn | 40 | Lane hedge | 5 per metre |',
      '| Blackthorn | 30 | Lane hedge | 5 per metre |', '| Rowan | 20 | Glade edge | 2.5 m |', '| Alder | 25 | Brook bank | 2 m |',
      '| Goat willow | 15 | Wet corner | 2 m |', '| Silver birch | 20 | Glade | 2.5 m |',
      '', 'Slit planting for the small whips. Heel in whatever we cannot plant the same day.',
      '', '## Before each work party',
      '- [x] Check the forecast (no planting in hard frost)',
      '- [x] Soak the roots for an hour',
      '- [ ] Stakes, canes and [[Tree guards]]',
      '- [ ] Flask, biscuits, first aid kit',
      '', 'Costs and survival are in **Planting-plan.sheet** (Documents). Part of the [[Willow Brook Wood]] plan.',
      '', '#planting #plan',
    ), { pinned: true }],
    ['order', 9, 2, 'Cwm Nursery order', lines(
      `Elis is dropping **240 bare-root whips** at the gate on ${d(0)}. Local seed, 40–60 cm. Paid: $288.75 including delivery.`,
      '', '- Keep the bags closed and shaded until planting',
      '- Count them against the [[Winter planting plan]]',
      '- Ask about 20 spare hazel for gaps in coupe B',
      '', '#planting #orders',
    )],
    ['ash', 16, 5, 'Ash dieback survey', lines(
      `Walked the top bank with Tom on ${d(-16)}. Of 41 ash:`,
      '', '- **9** dead or nearly dead beside the footpath: fell this winter',
      '- **18** with less than half the crown gone: keep and watch',
      '- **14** healthy so far. Some may be resistant, so **do not fell healthy ash**',
      '', 'Leave the trunks as deadwood where it is safe. Ben can mill the two straight ones for benches.',
      'Fill the gaps from the [[Winter planting plan]].',
      '', '#health #trees',
    )],
    ['oak', 33, 3, 'The Grandmother oak', lines(
      'Girth 4.9 m at chest height, which puts her near 300 years old. June says her father measured 4.6 m in 1971.',
      '', 'Living in her: a treecreeper in the bark, tawny owls in the hollow limb (see the [[Wildlife log]]), two lichens Priya wants photographed.',
      '', '**Rules:** no digging under the crown, no vehicles, keep the ivy.',
      '', '![The Grandmother oak](/Pictures/Grandmother-oak.png)',
      '', '#trees #wildlife',
    )],
    ['wildlife', 30, 0, 'Wildlife log', lines(
      'Everything seen and heard in the wood, newest first.', '',
      '| Date | Seen | Where |', '|---|---|---|',
      `| ${d(0)} | Flock of redwings on the last haws | Lane hedge |`,
      `| ${d(-1)} | Tawny owl calling, two of them | Grandmother oak |`,
      `| ${d(-3)} | Treecreeper | Grandmother oak |`,
      `| ${d(-5)} | Roe deer, a doe and a young one | Glade |`,
      `| ${d(-9)} | Fresh badger digging | Hazel coupe B |`,
      `| ${d(-14)} | Dipper bobbing on a stone | Brook, below the dams |`,
      `| ${d(-21)} | Woodcock put up from the bramble | Glade |`,
      '', 'Nina is checking for bat roosts before anything with a cavity is touched. Back to [[Willow Brook Wood]].',
      '', '#wildlife',
    )],
    ['coppice', 28, 6, 'Coppicing the hazel', lines(
      'A seven-year rotation, one coupe each winter, so there is always young growth, middle growth and catkins somewhere.',
      '', '- [x] Coupe A: cut last winter, regrowth knee high',
      `- [ ] Coupe B: this winter, weekend of ${d(t.next(6) + 7)}`,
      '- [ ] Coupe C: next winter',
      '', 'Cut low and angled so rain runs off. Pile brash over the stools against deer. The poles become stakes for the [[Tree guards]].',
      '', '#coppice',
    )],
    ['guards', 20, 4, 'Tree guards', lines(
      '1.2 m tubes against deer, 60 cm spirals against rabbits on the hedge whips.',
      '', '- [ ] Stake on the windward side', '- [ ] Tie loose enough for the trunk to thicken',
      '- [ ] Check after every gale (there is a weekly task for this)', '- [ ] Take guards off after five years so they do not litter the wood',
      '', 'Back to the [[Winter planting plan]].', '', '#planting',
    )],
    ['grant', 18, 1, 'Woodland grant notes', lines(
      `Priya says the claim must be in by **${d(7)}**. The first instalment has arrived.`,
      '', 'Still to attach:', '- [x] Plan (Grant-application.page in Documents)', '- [ ] Nursery and fencing receipts', '- [ ] Before and after photographs', '- [ ] Planting map',
      '', 'Numbers come from the [[Winter planting plan]].', '', '#funding #admin',
    )],
    ['volunteers', 22, 2, 'Volunteer day checklist', lines(
      '**Kit**', '- [x] Gloves in three sizes', '- [x] Spades for planting', '- [ ] Billhooks, sharpened and covered', '- [ ] Urn, mugs, biscuits',
      '', '**Safety talk, five minutes**', '1. Nobody works under a dead ash', '2. Blades covered when walking', '3. Thorns: gloves on, always', '4. Meet at the gate if anyone is missing',
      '', 'Sam keeps the sign-up list. Read [[Tree guards]] before handing them out. The big picture: [[Willow Brook Wood]].', '', '#volunteers',
    )],
    ['dams', 26, 11, 'Leaky dams on the brook', lines(
      'Two logs across the channel, a hand’s width off the bed, so low water passes underneath and floods back up and slow down.',
      '', 'Use felled ash from the [[Ash dieback survey]]. Check after every storm; the upstream one has shifted once already.',
      '', '> Slow the water at the top and the village floods less at the bottom. (Priya)',
      '', '#water',
    )],
    ['orchard', 35, 8, 'Orchard notes', lines(
      'Six apples and one perry pear, planted perhaps in the 1950s.', '', '- The tree by the pond gives sharp yellow cookers', '- Mistletoe on two: thin it, do not strip it', '- Prune while dormant, never more than a quarter in one winter',
      '', '#orchard #trees',
    )],
    ['spring', 12, 12, 'Ideas for spring', lines(
      'Things to do when the buds break:', '', '- Count the bluebells on the east bank', '- Put up bat boxes where Nina suggests', '- Invite Rosa’s class for a minibeast hunt', '- Make a bench from Ben’s milled ash', '- Clear the pond one third at a time',
      '', '![Bluebells last April](/Pictures/Bluebell-bank.png)', '', '#ideas #wildlife',
    )],
    ['today', 0, 0, t.day(0), lines(
      `# ${t.long(t.day(0))}`, '', '## Today',
      '- [ ] Meet Elis at the gate for the [[Cwm Nursery order]]', '- [ ] Heel in the trees', '- [ ] Ring Maya about the trailer', '- [x] Read the brook gauge',
      '', '## Notes', 'Frost in the glade until ten. The new [[Tree guards]] held through the wind.', '', '#daily',
    ), { daily: t.day(0) }],
  ];
}

export const oldPlanting = lines(
  'First thoughts: about 180 trees, mostly hazel and hawthorn. Ask Priya whether alder would cope on the brook bank.',
  '', '- [ ] Get a quote from Cwm Nursery', '- [ ] Walk the glade and count the gaps', '', '#planting #plan',
);

// ---------------------------------------------------------------- tasks

export const TASK_LISTS = [['Planting', '#8cc474'], ['Wildlife', '#63bfa6'], ['Volunteers', '#edae49'], ['Admin', '#6cbfdc'], ['Tools', '#e29066']];

export function tasks(t) {
  const sub = (...list) => list.map(([title, done], i) => ({ id: `s${i + 1}`, title, done: !!done }));
  const open = (id, title, list, due, more = {}) => ({ id, title, list, due: due === null ? '' : t.day(due), ...more });
  const done = (id, title, list, ago, more = {}) => ({ id, title, list, due: t.day(-ago), done: true, doneAt: t.ts(-ago, 15, 20), ...more });
  return [
    open('heel', 'Heel in the bare-root trees', 'Planting', 0, { priority: 3, tags: ['planting'], notes: 'Roots must not dry out. Trench by the gate, out of the wind.', subtasks: sub(['Dig a V-shaped trench', true], ['Lay the bundles in at 45°'], ['Cover the roots and firm with a boot']) }),
    open('guards', 'Check tree guards after the wind', 'Planting', 0, { priority: 2, repeat: 'weekly', notes: 'Straighten, re-stake, loosen tight ties.' }),
    open('maya', 'Ring Maya about borrowing the trailer', 'Volunteers', 0, { priority: 1, time: '17:00' }),
    open('map', 'Send Priya the planting map', 'Admin', -2, { priority: 2, tags: ['funding'], notes: 'The map is in Pictures: Wood-map.png' }),
    open('sharpen', 'Sharpen billhooks and the bow saw', 'Tools', 1, { tags: ['volunteers'] }),
    open('signin', 'Print the volunteer sign-in sheet', 'Volunteers', 2),
    open('owlbox', 'Put up two tawny owl boxes', 'Wildlife', 3, { priority: 2, subtasks: sub(['Cut the boards', true], ['Screw the boxes together', true], ['Borrow the long ladder'], ['Fix at 4 m, facing north-east']) }),
    open('whips', 'Order spare hazel for coupe B', 'Planting', 5, { priority: 1 }),
    open('claim', 'Submit the woodland grant claim', 'Admin', 7, { priority: 3, tags: ['funding'], subtasks: sub(['Write the plan', true], ['Gather receipts'], ['Attach before and after photos'], ['Check the totals']) }),
    open('felling', 'Book Tom to fell the dead ash by the path', 'Admin', 10, { priority: 2, tags: ['health'] }),
    open('prune', 'Prune the old apple trees', 'Planting', 16, { tags: ['orchard'] }),
    open('sign', 'Paint a sign for the gate', 'Tools', null, { notes: '“Willow Brook Wood. Dogs on leads in spring, please.”' }),
    open('dormouse', 'Read up on dormouse nest tubes', 'Wildlife', null),
    open('stile', 'Find out who owns the old stile', 'Admin', null),
    done('walk', 'Walk the boundary with June', 'Admin', 6),
    done('bramble', 'Clear bramble from the glade', 'Planting', 4, { tags: ['volunteers'] }),
    done('latch', 'Mend the gate latch', 'Tools', 3),
    done('orderguards', 'Order tree guards and stakes', 'Planting', 2, { tags: ['planting'] }),
    done('photo', 'Photograph the brook after rain', 'Wildlife', 1),
    done('camera', 'Change the trail camera batteries', 'Wildlife', 0),
  ];
}

// ---------------------------------------------------------------- calendar

const COLOUR = { moss: '#8cc474', teal: '#63bfa6', lake: '#6cbfdc', violet: '#ab9ae8', berry: '#e07a9d', clay: '#e29066', amber: '#edae49' };

export function events(t) {
  const ev = (id, title, k, start, end, more = {}) => ({
    id, title, date: t.day(k), endDate: t.day(more.days ? k + more.days - 1 : k), start: start || '', end: end || '', allDay: !start,
    location: '', notes: '', color: '', repeat: null, every: 1, weekdays: [], until: null, skip: [], remind: null, ...more, days: undefined,
  });
  const sat = t.next(6);
  return [
    ev('party', 'Saturday work party', sat - 21, '10:00', '13:00', { repeat: 'weekly', weekdays: [6], location: 'Willow Brook gate', color: COLOUR.moss, remind: 1440, notes: 'Planting and guards. Bring gloves and a flask; tools provided.' }),
    ev('delivery', 'Trees arrive from Cwm Nursery', 0, '09:00', '09:30', { location: 'The gate', color: COLOUR.teal, notes: '240 whips. Check the roots are damp.' }),
    ev('gauge', 'Read the brook gauge with Sam', 0, '15:00', '15:30', { location: 'Lower dam', color: COLOUR.lake }),
    ev('june', 'Lunch with June', 1, '12:30', '14:00', { location: 'June’s kitchen', color: COLOUR.berry, notes: 'Ask where the bluebells used to be. Take the map.' }),
    ev('tom', 'Tom: mark the ash for felling', 2, '14:00', '15:30', { location: 'Glade', color: COLOUR.amber, remind: 60 }),
    ev('owls', 'Owl listening walk', 3, '17:00', '18:30', { location: 'Grandmother oak', color: COLOUR.violet }),
    ev('priya', 'Ecology walk with Priya', 4, '11:00', '12:30', { location: 'Top bank', color: COLOUR.lake, remind: 30 }),
    ev('talk', 'Village hall: the wood so far', 6, '19:00', '21:00', { location: 'Village hall', color: COLOUR.violet, notes: 'Slides: Village-hall-talk.deck in Documents.' }),
    ev('deadline', 'Grant claim deadline', 7, '', '', { color: COLOUR.clay, remind: 2880 }),
    ev('nina', 'Nina: bat roost check', 9, '15:30', '17:00', { location: 'Old oak wood', color: COLOUR.violet }),
    ev('coppice', 'Hazel coppicing weekend', sat + 7, '', '', { days: 2, location: 'Coupe B', color: COLOUR.moss, remind: 2880 }),
    ev('count', 'Dawn bird count', -1, '07:45', '08:45', { location: 'Footpath', color: COLOUR.lake }),
    ev('stakes', 'Collect stakes from Ben', -2, '10:00', '11:00', { location: 'Ben’s yard', color: COLOUR.amber }),
    ev('cards', 'Trail camera: swap the memory card', -4, '16:00', '16:30', { location: 'Badger bank', color: COLOUR.teal }),
    ev('bonfire', 'Brash bonfire and soup', -8, '16:00', '19:00', { location: 'Glade', color: COLOUR.clay }),
    ev('tomsurvey', 'Ash survey with Tom', -16, '10:00', '12:00', { location: 'Top bank', color: COLOUR.amber }),
  ];
}

// ---------------------------------------------------------------- contacts

export function contacts(t) {
  const person = (id, name, more) => ({ id, name, email: `${id}@example.org`, phone: '', org: '', birthday: '', address: '', notes: '', account: '', tags: [], favorite: false, color: '', ...more });
  const soon = (k, year) => (year ? `${year}-` : '--') + t.md(k);
  return [
    person('june', 'June Calloway', { phone: '555-0142', birthday: soon(0, 1947), address: 'Brook Cottage, Lane End', notes: 'Her father looked after the wood until 1978. Knows where everything was.', tags: ['neighbour', 'history'], favorite: true }),
    person('maya', 'Maya Okonjo', { phone: '555-0117', org: 'Westfield Farm', birthday: soon(5), notes: 'Lends the trailer. Likes firewood in return.', tags: ['neighbour'], favorite: true }),
    person('sam', 'Sam Ferreira', { phone: '555-0163', birthday: soon(12, 1991), notes: 'Keeps the volunteer sign-up list.', tags: ['volunteers'], favorite: true }),
    person('tom', 'Tom Hartley', { phone: '555-0188', org: 'Hartley Tree Care', notes: 'Tree surgeon. Did the ash survey.', tags: ['trees', 'contractor'] }),
    person('priya', 'Priya Raman', { phone: '555-0125', org: 'County Ecology Service', birthday: '--05-18', notes: 'Grant adviser. Wants photographs of the lichens.', tags: ['grant', 'ecology'] }),
    person('elis', 'Elis Jones', { phone: '555-0109', org: 'Cwm Nursery', notes: 'Native bare-root trees. Order by October for the best choice.', tags: ['supplier'] }),
    person('nina', 'Nina Kowalski', { phone: '555-0171', org: 'Valley Bat Group', birthday: '--09-02', tags: ['ecology', 'volunteers'] }),
    person('ben', 'Ben Adeyemi', { phone: '555-0136', org: 'Adeyemi Mobile Sawmill', birthday: soon(24), notes: 'Can mill the straight ash logs on site.', tags: ['supplier'] }),
    person('rosa', 'Rosa Lindqvist', { phone: '555-0154', org: 'Hillside Primary School', birthday: '--03-21', notes: 'Class of 28 would like to visit in spring.', tags: ['school'] }),
    person('jonah', 'Jonah Price', { phone: '555-0190', org: 'Price Fencing', tags: ['supplier', 'contractor'] }),
  ];
}

// ---------------------------------------------------------------- habits

export function habits(t) {
  // Since the day the gate keys arrived, five weeks ago.
  const ticks = (want) => Object.fromEntries(Array.from({ length: 34 }, (_, k) => k).filter(want).map((k) => [t.day(-k), true]));
  const weekday = (k) => (t.weekdayToday - (k % 7) + 7) % 7;
  const journalDays = new Set(journal(t).map((e) => e.date));
  return [
    ['walk', 'Walk the wood', '#5f9e4a', 7, ticks((k) => k <= 11 || (k > 12 && k % 6 !== 0))],
    ['gauge', 'Read the brook gauge', '#3b8fb8', 5, ticks((k) => k > 0 && weekday(k) >= 1 && weekday(k) <= 5 && k % 17 !== 3)],
    ['write', 'Write in the journal', '#8a67c2', 4, Object.fromEntries([...journalDays].map((d) => [d, true]))],
    ['sighting', 'Log a wildlife sighting', '#2a9884', 4, ticks((k) => k % 2 === 0 || k % 7 === 1)],
    ['stretch', 'Stretch after digging', '#c98a1c', 3, ticks((k) => k % 3 === 1 || k % 11 === 4)],
  ].map(([id, name, color, target, days], order) => ({ id, name, color, target, days, archived: false, reminder: '', order }));
}

// ---------------------------------------------------------------- journal

export function journal(t) {
  return [
    [0, 4, ['planting'], 'Frost until ten, then bright. The redwings are stripping the lane hedge. Trees arrive today and I am nervous about getting 240 of them in before the roots mind.'],
    [1, 5, ['wildlife', 'owls'], 'Two tawny owls calling to each other across the glade just before six. Stood with the torch off until my feet went numb. Worth it.'],
    [2, 3, ['admin'], 'Receipts, forms, the kitchen table. Priya says the claim is nearly there. Dull day, necessary day.'],
    [4, 4, ['volunteers'], 'Five people turned up to clear bramble and we found an old stone trough underneath. Sam brought soup. My arms are scratched to the elbows.'],
    [5, 2, ['weather'], 'Gale all night. Three guards flat and the upstream dam has shifted. Put them back in the rain.'],
    [6, 5, ['june', 'history'], 'Walked the boundary with June. She showed me where the charcoal burners’ hearth was, a black circle you would never notice. She talked about her father all the way round.'],
    [8, 4, ['volunteers'], 'Brash bonfire. Smoke in my hair, soup in a mug, and the glade looks like a room with the furniture moved out.'],
    [9, 3, ['wildlife'], 'Badgers have been digging in coupe B. Moved the stacking area so we stay off the sett.'],
    [11, 4, ['water'], 'Brook high and brown. The dams are doing what they should: a little lake behind each.'],
    [13, 2, ['trees'], 'Ash survey totted up. Nine to come down. I liked those trees.'],
    [14, 4, ['wildlife'], 'A dipper on the stones below the lower dam. First one I have seen here.'],
    [16, 3, ['trees', 'planning'], 'Tom came. Honest about the ash, cheerful about the oak. She will outlast us, he said.'],
    [19, 4, ['planning'], 'Drew the map properly at last. Seeing it on one page made the winter feel possible.'],
    [23, 5, ['oak'], 'Measured the Grandmother oak with Maya: 4.9 m. We held the tape and said nothing for a while.'],
    [28, 3, ['orchard'], 'Looked over the old apples. More alive than they look.'],
    [33, 4, ['beginnings'], 'First whole day in the wood with the keys to the gate in my pocket. Got lost in 3.5 acres, which takes some doing.'],
  ].map(([k, mood, tags, body]) => ({ id: `demo-j${k}`, date: t.day(-k), mood, tags, body, ago: k }));
}

// ---------------------------------------------------------------- ledger

export const ACCOUNTS = [['Bank', 3200], ['Cash', 90]];
export const CATEGORIES = [['Groceries', 'expense'], ['Eating out', 'expense'], ['Rent', 'expense'], ['Utilities', 'expense'], ['Transport', 'expense'], ['Health', 'expense'], ['Shopping', 'expense'], ['Fun', 'expense'], ['Other', 'expense'], ['Salary', 'income'], ['Other income', 'income'],
  ['Trees', 'expense'], ['Guards and fencing', 'expense'], ['Tools', 'expense'], ['Volunteers', 'expense'], ['Insurance', 'expense'], ['Grants', 'income'], ['Firewood sales', 'income']];
export const BUDGETS = [['Trees', 320], ['Guards and fencing', 250], ['Tools', 150], ['Volunteers', 60], ['Transport', 80]];

export function transactions(t) {
  // [days ago, amount, category, payee, note, account]; "this month" entries never slip into last month.
  const recent = [
    [0, -288.75, 'Trees', 'Cwm Nursery', '240 bare-root whips, delivered', 'Bank'],
    [2, -186.0, 'Guards and fencing', 'Price Fencing', 'Tree tubes and stakes', 'Bank'],
    [3, -14.2, 'Volunteers', 'Lane End Stores', 'Tea, milk and biscuits', 'Cash'],
    [5, -62.5, 'Tools', 'Farm and Forest', 'Billhook and loppers', 'Bank'],
    [6, 120.0, 'Firewood sales', 'Maya Okonjo', 'Six sacks of ash logs', 'Cash'],
    [9, -38.4, 'Transport', 'Fuel', 'Trailer runs to the sawmill', 'Bank'],
    [12, 1500.0, 'Grants', 'Woodland restoration grant', 'First instalment', 'Bank'],
    [14, -45.0, 'Tools', 'Adeyemi Sawmill', 'Saws and billhooks sharpened', 'Cash'],
    [18, -28.0, 'Other', 'Timber yard', 'Boards for the owl boxes', 'Bank'],
    [21, -26.75, 'Volunteers', 'Lane End Stores', 'Soup and bread', 'Cash'],
  ].map(([k, ...rest]) => [t.recent(k), ...rest]);
  const earlier = [
    [34, -412.0, 'Tools', 'Farm and Forest', 'Bow saws, gloves, first aid kit', 'Bank'],
    [38, 75.0, 'Other income', 'Village fete stall', 'Donations', 'Cash'],
    [44, -52.0, 'Transport', 'Fuel', 'Fetching fencing timber', 'Bank'],
    [47, -96.0, 'Guards and fencing', 'Price Fencing', 'Gate repair timber', 'Bank'],
    [55, -320.0, 'Other', 'Hartley Tree Care', 'Ash dieback survey', 'Bank'],
    [63, 160.0, 'Firewood sales', 'Neighbours', 'Eight sacks', 'Cash'],
    [70, -64.0, 'Trees', 'Cwm Nursery', 'Deposit', 'Bank'],
    [72, -22.6, 'Volunteers', 'Lane End Stores', 'Refreshments', 'Cash'],
    [88, -130.0, 'Tools', 'Trail camera', 'Camera and memory cards', 'Bank'],
    [95, 500.0, 'Other income', 'Community fund', 'Start-up award', 'Bank'],
  ].map(([k, ...rest]) => [t.day(-k), ...rest]);
  return [...earlier, ...recent].map(([date, amount, category, payee, note, account], i) => ({ id: `demo-tx${i + 1}`, date, amount, category, payee, note, account }));
}

// ---------------------------------------------------------------- flashcards

export const DECKS = [
  ['demo-winter', 'Winter tree ID', 'Name the tree with no leaves to help you', [
    ['Smooth grey bark; long, thin, copper-brown buds', 'Beech (Fagus sylvatica)'],
    ['Black, velvety buds in opposite pairs', 'Ash (Fraxinus excelsior)'],
    ['Cluster of plump buds at the tip of each twig', 'Oak (Quercus)'],
    ['Yellow-green catkins already dangling in January', 'Hazel (Corylus avellana)'],
    ['Dense thorns, dark bark, white blossom before any leaf', 'Blackthorn (Prunus spinosa)'],
    ['Purple buds on stalks, little woody cones', 'Alder (Alnus glutinosa)'],
    ['White bark that peels in papery strips', 'Silver birch (Betula pendula)'],
    ['Large, sticky, chestnut-brown buds', 'Horse chestnut (Aesculus)'],
    ['Purple-grey hairy buds, smooth shiny bark', 'Rowan (Sorbus aucuparia)'],
    ['Zig-zag twigs, short thorns, dark red haws', 'Hawthorn (Crataegus monogyna)'],
    ['One bud scale like a little cap; loves wet ground', 'Goat willow (Salix caprea)'],
    ['Evergreen, spiny leaves, red berries', 'Holly (Ilex aquifolium)'],
  ]],
  ['demo-calls', 'Calls in the wood', 'Who is that?', [
    ['A loud “teacher, teacher”', 'Great tit'], ['“Twit” answered by “twoo”', 'Tawny owls: two birds calling to each other'], ['A very loud trill from a very small bird', 'Wren'],
    ['A ringing laugh from the tree tops', 'Green woodpecker'], ['Thin high “seep” from a winter flock', 'Redwing'], ['Each phrase repeated two or three times', 'Song thrush'],
  ]],
];

// ---------------------------------------------------------------- clock and calculator

export const CITIES = [['Reykjavík', 'Atlantic/Reykjavik'], ['Nairobi', 'Africa/Nairobi'], ['Kyoto', 'Asia/Tokyo'], ['Vancouver', 'America/Vancouver']].map(([name, zone]) => ({ name, zone }));

export const SUMS = [ // newest first: [expression, result]
  ['4.9/pi', '1.559718'], ['pi*(4.9/(2*pi))^2', '1.910648'], ['30+60+40+30+20+25+15+20', '240'], ['288.75/240', '1.203125'],
  ['1.4*170+0.35*70', '262.5'], ['3.5*4046.86', '14164.01'],
];

// ---------------------------------------------------------------- mail and chat

export const letters = (t) => [
  {
    id: 'demo-tour', read: false, starred: false, ago: 0, subject: 'Your demo wood is ready to explore',
    body: lines(
      'Hello, and welcome to **Willow Brook Wood**, an invented wood that fills this demo account so every app has something real to show.',
      '', 'Things worth trying:', '',
      '- **Notes**: open *Willow Brook Wood* and follow its links',
      '- **Mycelium**: see how notes, people, tasks and files are joined',
      '- **Tasks** and **Calendar**: a week of winter work, dated from today',
      '- **Code**: preview `/Projects/sapling-planner/index.html` and plant some trees',
      '- **Terminal**: press the up arrow for `sh /Projects/scripts/woodland.sh`, then Enter',
      '- **Sheets**: the planting budget with its formulas and charts',
      '- **Slides**: present the village hall talk',
      '- **Music** and **Studio**: recordings made for the wood, and a song to remix',
      '- **Rings**: the last few weeks, ring by ring',
      '', 'Change anything you like. It is your wood now.', '', 'the Understory team',
    ),
  },
  {
    id: 'demo-map', read: true, starred: true, ago: 3, subject: 'The map of the wood', attach: '/Pictures/Wood-map.png',
    body: lines('Attached is the map for your planting plan. **Save to Files** puts a copy in Downloads.', '', 'Happy planting,', 'the Understory team'),
  },
];

export const draftLetter = (t) => ({
  subject: `Work party on ${t.pretty(t.day(t.next(6)))}`,
  body: lines('Hello all,', '', 'We start at 10:00 at the gate. Planting first, soup after.', '', 'Please bring:', '- gloves', '- boots', '- a flask', '', 'Dogs welcome on leads.'),
});

export const chatLines = [ // [days ago, hour, minute, text, reaction]
  [6, 18, 5, 'Walked the whole boundary today. The old charcoal hearth is still there.', '🔥'],
  [4, 16, 40, 'Bramble is out of the glade. We found a stone trough under it!', '🎉'],
  [2, 9, 12, 'Guards and stakes have arrived. Planting can start as soon as the trees do.', '🌱'],
  [1, 18, 2, 'Two tawny owls by the Grandmother oak just now. Come and listen one evening.', '🦉'],
  [1, 20, 45, 'Trees arrive tomorrow at nine. The gate will be open all day.', '❄️'],
];
