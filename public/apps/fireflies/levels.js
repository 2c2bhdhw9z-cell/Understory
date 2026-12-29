// Twenty hand-ordered puzzles. `par` is the fewest lanterns that solves each one; the test re-proves it with the solver.
export const CHAPTERS = [
  { name: 'The clearing', hint: 'One light, a few fireflies', from: 0, to: 6 },
  { name: 'Among the trees', hint: 'Trunks cast shadows', from: 6, to: 11 },
  { name: 'Still water and moss', hint: 'Ponds refuse lanterns, moss catches wings', from: 11, to: 15 },
  { name: 'Two colours', hint: 'Amber to amber, blue to blue', from: 15, to: 20 },
];

const L = (name, w, h, par, rows, tip) => ({ name, w, h, par, rows, tip });

export const LEVELS = [
  L('First light', 5, 5, 1, ['.....', '.....', 'a...A', '.....', '.....'], 'Click the flower to light your lantern there. The firefly sees it along its row and flies over.'),
  L('Round the corner', 5, 5, 2, ['.....', 'a....', '.....', '...A.', '.....'], 'Fireflies only see along their row and column. Bring it to a square level with the bloom first.'),
  L('Two hear it', 5, 5, 1, ['.....', '.....', 'aA.Aa', '.....', '.....'], 'When two or more see one light, they all stop one square short of it.'),
  L('Three sparks', 5, 5, 3, ['..A..', '.....', 'a....', '....A', '..a..']),
  L('Fallen pine', 5, 5, 3, ['..a..', '...A.', '....T', '.A..a', '....T'], 'A trunk blocks both the light and the way.'),
  L('Crossed paths', 5, 5, 4, ['a....', 'A.T..', '..AT.', '...Ta', '.....'], 'The first firefly on a beam hides the ones behind it.'),
  L('Old oaks', 5, 5, 4, ['T....', '.aa.T', 'A.TT.', '.....', '....A']),
  L('The hedge', 6, 6, 5, ['.a....', '..Ta.T', '...T..', '....TA', '.A....', '..T...']),
  L('Thicket', 6, 6, 4, ['.TT...', '.A.T..', '.aA..A', '...T..', 'aT...a', '......']),
  L('Bramble gate', 6, 6, 5, ['.T....', '.T...a', 'T.....', '....Aa', '..A..a', 'TATT..']),
  L('The hollow', 6, 6, 6, ['.....A', '.A...T', '..a...', '.TT..T', '...TT.', '..A.aa']),
  L('Still water', 6, 6, 5, ['T..~..', '.....A', '~.~...', 'TA...T', 'aaA...', 'a...T.'], 'Light crosses a pond, but no lantern can hang over it.'),
  L('Mosslight', 6, 6, 6, ['...TA.', '..aTT.', '.~.TA.', '....a~', '..aA..', 'm..~..'], 'A firefly that flies onto moss stops there.'),
  L('Reed maze', 6, 6, 6, ['a..T~.', '.T.~~.', '...A.A', 'T...~a', '.A.a..', '...mm.']),
  L('Black pond', 6, 6, 7, ['~....T', 'A.....', 'Ta..A~', '.T..A.', 'a..ma.', '.~.Tm.']),
  L('Blue hour', 6, 6, 6, ['.a.T..', '......', 'Ba.A..', '~.A...', '.~.b..', 'TT....'], 'Blue fireflies rest only on blue blooms.'),
  L('Two lamps', 6, 6, 7, ['...maA', '..~.~a', '.T.T..', 'A..B..', '....bT', '..T...']),
  L('Marsh lights', 6, 6, 7, ['.a...T', '~..B..', 'm.AA.T', '~abT..', '...B.b', '.m.T..']),
  L('Deep wood', 6, 6, 8, ['.~.Baa', '..BmAm', '.~..b.', '..T.Tb', '.T...~', '..TA.T']),
  L('Longest night', 7, 7, 8, ['...a..T', '.T....~', '..Aa~T.', 'm.mTBT.', 'b..T~Tb', '..A....', '......B']),
];
