import { INK, Pix } from "./pix.ts";

// Small colored pictures: one for each kind of floor, and a few signs for the
// pages. They hang on the walls of the building too.

const colors: Record<string, string> = {
  k: INK, w: "#fff6e4", W: "#e2d3b8", b: "#4a8fd0", B: "#2c5c94", c: "#a5d2f7", g: "#4fa96f", G: "#2f7a50", y: "#ffcb5c", Y: "#d99a32", r: "#d8503f", R: "#9a3230",
  o: "#e98232", p: "#8f72d4", P: "#5b46b0", s: "#a9b1c9", d: "#5c5885", t: "#37a096", n: "#8a5236", N: "#c98a50", m: "#f0a3b4", a: "#b57a4c", e: "#f0c8a0",
};
const art = {
  website: ["ddddddddddd", "dryddddddcd", "ddddddddddd", "wcccccccccw", "wccyycccccw", "wccyyccccgw", "wccccggcggw", "wcgggggggGw", "wwwwwwwwwww", "wsssswwbbbw", "wwwwwwwwwww"],
  webapp: ["ddddddddddd", "dryddddddcd", "ddddddddddd", "wwwwwwwwgww", "wdddwwwggww", "wdwggwggwww", "wdddgggwwww", "wwwwwgwwwww", "wdddwssssww", "wdwdwsssssw", "wdddwwwwwww"],
  game: ["...........", "...k.......", "...kkkk....", "......k....", ".ppp..kppp.", "ppppppppppp", "pwpppppprpp", "wwwppppyppp", "pwpppppppgp", "ppppPPPpppp", ".PP.....PP."],
  automation: ["....sss....", ".ss.sss.ss.", ".sssssssss.", "..sssssss..", "ssssdddssss", "sssdyyydsss", "ssssdddssss", "..sssssss..", ".sssssssss.", ".ss.sss.ss.", "....sss...."],
  data: ["w..........", "w.......rR.", "w.......rR.", "w....yY.rR.", "w....yY.rR.", "w....yY.rR.", "w.gG.yY.rR.", "w.gG.yY.rR.", "w.gG.yY.rR.", "w.gG.yY.rR.", "wwwwwwwwwww"],
  software: ["ddddddddddd", "dkkkkkkkkkd", "dkgkkkkkkkd", "dkkgkkkkkkd", "dkkkgkkkkkd", "dkkgkkkkkkd", "dkgkkgggkkd", "dkkkkkkkkkd", "ddddddddddd", "....sss....", "..sssssss.."],
  writing: ["wwwwwwww...", "wddddddw.ro", "wwwwwwwwrro", "wddddwwyyr.", "wwwwwwyyY..", "wdddwyyYw..", "wwwwyyYww..", "wddwwYwdw..", "wwwkwwwww..", "wdddddddw..", "wwwwwwwww.."],
  research: [".nnnnnnnn..", ".wwwwwwwn..", ".wddddwwn..", ".wwwwwBBB..", ".wdddBcccB.", ".wwwBcwcccB", ".wddBcccccB", ".wwwBcccccB", ".wwwwBcccBn", ".wwwwwBBBnN", "..........N"],
  other: ["....yyy....", "...yyyyy...", "...yyyyyY..", "..yyydyyY..", "..yyyyyyY..", "..yydydyY..", "...yydyY...", "...yydyY...", "....sss....", "....ddd....", "....sss...."],
  features: ["....GGG....", "....GgG....", "....GgG....", "....GgG....", "GGGGGgGGGGG", "GgggggggggG", "GGGGGgGGGGG", "....GgG....", "....GgG....", "....GgG....", "....GGG...."],
  testing: ["..s.....s..", "...s...s...", "....ddd....", "s..ddddd..s", ".srrrdrrrs.", "..rkrdrkr..", "ssrrrdrrrss", "..rkrdrkr..", ".srrrdrrrs.", "s..rrdrr..s", "....rdr...."],
  design: ["...NNNNN...", ".NNNNNNNNN.", ".NrrNNbbNN.", "NNrrNNbbNNN", "NNNNNNNNyyN", "NggNNNNNyyN", "NggNN...NNN", "NNNN.....N.", ".NppNN.....", "..NppNN....", "....NNNN..."],
  upkeep: ["BBBBBBBBBBB", "BcccccbbbbB", "BccccccbbwB", "BcccccbbwwB", "BcwccbbwwbB", "BcwwcbwwbbB", ".BcwwwwbbB.", ".BccwwbbbB.", "..BccbbbB..", "...BcbbB...", "....BBB...."],
  docs: ["...........", ".wwww.wwww.", "wwwwwkwwwww", "wdddwkwdddw", "wwwwwkwwwww", "wdddwkwddww", "wwwwwkwwwww", "wddwwkwdddw", "wwwwwkwwwww", "ttttwkwtttt", ".tttttttt.."],
  moon: ["....yyyy...", "..yyyyy....", ".yyyyy...w.", ".yyyy......", "yyyyy......", "yyyyy....w.", "yyyyy......", "yyyyyy....y", ".yyyyyyyyyY", ".Yyyyyyyyy.", "...YYYYY..."],
  camera: ["...........", "...ddd.....", ".ddddddddd.", "ddddddddryd", "dddsssssddd", "ddssBBBssdd", "ddsBcwbBsdd", "ddsBccbBsdd", "ddssBBBssdd", "dddsssssddd", ".ddddddddd."],
  plane: ["..........w", "........www", "......wwwwW", "....wwwwWww", "..wwwwwWwwW", "wwwwwwWwwW.", ".WWwWWwwwW.", "....WwwwW..", "....WWwwW..", "....W.WW...", "....W......"],
  folder: ["...........", ".YYYY......", "YyyyyY.....", "YYYYYYYYYY.", "YyyyyyyyyyY", "yyyyyyyyyyY", "yyyyyyyyyyY", "yyyyyyyyyyY", "yyyyyyyyyyY", "YYYYYYYYYYY", "..........."],
  project: ["...........", ".YYYY......", "YyyyyY.....", "YYYYYYYYYY.", "YyyyyyyyyyY", "yyyyyyyGyyY", "yyyyyyGgyyY", "yyGyyGgyyyY", "yyGgGgyyyyY", "YYYGgYYYYYY", "..........."],
  team: ["...nn......", "..nnnn.....", "..eeee..oo.", "..eeee.oooo", "...ee..aaaa", ".bbbbb.aaaa", "bbbbbbb.aa.", "bbbbbbbrrrr", "bbbbbbbrrrr", "bbbbbbbrrrr", "bbbbbbbrrrr"],
  bell: ["...........", "....kkk....", ".....k.....", "...yyyyy...", "..ywyyyyY..", ".ywyyyyyYY.", ".ywyyyyyYY.", ".yyyyyyyYY.", ".YYYYYYYYY.", "nnnnnnnnnnn", "aaaaaaaaaaa"],
  book: ["...........", ".PPPPPPPPw.", ".PppppppPw.", ".PpyyyypPw.", ".PpppppPPw.", ".PpyyyypPw.", ".PppppppPw.", ".PppppppPw.", ".PPPPPPPPw.", ".PwwwwwwwW.", "..PPPPPPPP."],
  cup: ["..w...w....", "...w...w...", "..w...w....", "...........", "rrrrrrrr...", "rmrrrrrrrr.", "rmrrrrrR.r.", "rmrrrrrR.r.", "rrrrrrrRrr.", "rrrrrrRR...", ".rrrrrR...."],
} as const;
export type EmblemId = keyof typeof art;
export const isEmblem = (id: string): id is EmblemId => Object.hasOwn(art, id);
export const SIDE = 11;

/** Drawn straight onto another picture. */
export const stamp = (p: Pix, x: number, y: number, id: EmblemId): Pix => p.map(x, y, [...art[id]], colors);
export const emblem = (id: EmblemId): Pix => stamp(new Pix(SIDE + 2, SIDE + 2).at(1, 1), 0, 0, id).outline();
/** What a floor is for, framed for its wall. */
export const framed = (p: Pix, x: number, y: number, id: EmblemId): Pix => stamp(p.box(x, y, 17, 17, INK).box(x + 1, y + 1, 15, 15, "#8a5236").box(x + 2, y + 2, 13, 13, "#3c3463"), x + 3, y + 3, id);
