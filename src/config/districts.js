// Local art direction, independent of the layout, loot and physics seeds.
// A pair of tree colours is sampled once per lobe, just like the wild foliage.
const district = (walls, roofs, soil, path, leaves, rock) => ({
  walls: walls.split(' '), roofs: roofs.split(' '), soil, path, leaves: leaves.split(' '), rock,
});
export const districts = {
  HIGHCASTLE: district('#c5af91 #b9a284 #e0c49b', '#23437a #345b92', '#94a261', '#b9a68c', '#9d3e37 #d56539'),
  PINEWATCH: district('#995831 #bf8148 #774125', '#155450 #217568', '#497546', '#a38256', '#357457 #579048'),
  'CRYSTAL SPRINGS': district('#e6f4f3 #ade5dc #b2ddec', '#137bb0 #11949c', '#6bb5a0', '#e0ead9', '#46969f #66cfc2', '#7a91b8'),
  SUNMEADOW: district('#be3523 #f2bf75 #cd492b', '#95291f #793829', '#c4ae4f', '#b17635', '#95a83b #daa43a'),
  'BOULDER BLUFFS': district('#b86d45 #ec994c #cc8466', '#753224 #9c3d23', '#c17145', '#e2a36f', '#99612b #b88630', '#b45d38'),
  'OLD FOUNDRY': district('#934331 #b04a27 #924a39', '#382e37 #523938', '#836355', '#5c514c', '#b35621 #d88837'),
  LOWTIDE: district('#dddac2 #2995b1 #8dc9d8', '#214267 #24528a', '#b4bd84', '#deb781', '#37876c #75b36a'),
  SKYLINE: district('#6c92ac #92aec9 #cadbe4', '#263750 #365272', '#738d7b', '#a9b5b7', '#427b68 #64a166'),
  'COVE POINT': district('#ffc781 #fff2d6 #f47e62', '#d0452e #b83925', '#d2bc75', '#b9794b', '#31a07d #88bd4d'),
  'RUSTY YARD': district('#43738b #b26d37 #40718c', '#b4481e #dc6726', '#9e744f', '#c29867', '#a68d44 #c0a640', '#8e6d54'),
  'THE QUARRY': district('#b0b4b1 #d3cbaf #878c90', '#48525b #635f59', '#a29e8f', '#cdc6ae', '#788b46 #8a9e60', '#bcbcaf'),
  'TIMBER TRAIL': district('#87432c #b76a33 #c38b54', '#942d19 #bb4623', '#aa803a', '#cc995b', '#c44a1b #ec9225'),
  'WILLOW FARM': district('#f4dec2 #7fb6a0 #e7ce90', '#237763 #3f9070', '#98b456', '#dcc38a', '#669e4c #b5c847'),
  IRONWORKS: district('#476376 #667584 #40556c', '#e39e20 #d58119', '#7e877e', '#495767', '#3c7162 #569181'),
  'GLOW POOL': district('#f9d1e4 #ecd8ff #f8eee0', '#822d84 #b14586', '#9187b5', '#f4cadd', '#d75a95 #f296b9', '#ac80ac'),
};
