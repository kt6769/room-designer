import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDims, pageInfo } from '../src/dims.ts';

const near = (a: number | undefined, b: number) => assert.ok(a !== undefined && Math.abs(a - b) < 0.06, `${a} vs ${b}`);
const check = (text: string, w: number, d: number, h?: number, title = '') => {
  const r = parseDims(text, title);
  near(r.w, w); near(r.d, d); if (h) near(r.h, h);
  return r;
};
// Sizes in inches, as the shops quoted below write them.
const inches = (text: string, w: number, d: number, h?: number, title = '') => check(text, w * 2.54, d * 2.54, h && h * 2.54, title);
// The way the app calls it: title in front of the page text.
const page = (html: string) => { const p = pageInfo(html); return parseDims(p.title + ' . ' + p.text, p.title); };
const nothing = (text: string, title = '') => {
  const r = parseDims(title ? title + ' . ' + text : text, title);
  assert.deepEqual([r.w, r.d, r.h], [undefined, undefined, undefined], `found "${r.found}"`);
};

test('reads the common ways shops write sizes', () => {
  check('Overall: 32\'\' H X 84\'\' W X 36\'\' D', 213.36, 91.44, 81.28);
  check('Product Dimensions 35"D x 84"W x 32"H', 213.36, 88.9, 81.28);
  check('Width: 228 cm Depth: 95 cm Height: 83 cm', 228, 95, 83);
  check('Item size 84 x 36 x 32 inches', 213.36, 91.44, 81.28);
  check('Measures 60½" wide, 30 1/4" deep and 29" high', 153.67, 76.835, 73.66);
  check('Width (in): 72 Depth (in): 20 Height (in): 30', 182.88, 50.8, 76.2);
  check('Dimensions: 160 x 200 cm', 160, 200);
});

test('ignores part sizes and spots shapes', () => {
  check('Seat height: 18 in. Arm height: 25 in. Overall dimensions: Width: 80 in, Depth: 35 in, Height: 34 in', 203.2, 88.9, 86.36);
  assert.equal(check('Diameter: 42 in. Height: 30 in.', 106.68, 106.68, 76.2).shape, 'round');
  assert.equal(parseDims('110"W x 65"D x 33"H', 'Harmony L-Shaped Sectional').shape, 'L');
  // real wording from an IKEA sofa page: part sizes sit between the real ones, package sizes follow
  check('Measurements Depth 37 3/8 " Height 32 5/8 " Seat depth 23 5/8 " Seat height 17 3/4 " Seat width 70 7/8 " Width 89 3/8 " Packaging This product comes as 2 packages. 1 × KIVIK Sofa 805.195.31 Package 1 Width: 36 ½ " Height: 22 ½ " Length: 72 " Weight: 134 lb', 227.01, 94.93, 82.87);
  assert.equal(parseDims('nothing useful here').w, undefined);
});

test('pulls title, picture and text out of a page', () => {
  const p = pageInfo('<html><head><title>x</title><meta property="og:title" content="Oak Desk &amp; Hutch"><meta content="https://a.b/c.jpg" property="og:image"><style>p{}</style><script>var a="99 x 99 x 99 in"</script></head><body><p>Width:&nbsp;60&quot;</p><p>Depth: 24&quot;</p></body></html>');
  assert.equal(p.title, 'Oak Desk & Hutch');
  assert.equal(p.image, 'https://a.b/c.jpg');
  check(p.text, 152.4, 60.96);
});

// ── Real wording, one or two sentences per shop page (fetched Dec 2026) ──────────────────────────

test('IKEA: label-then-number lists with part and package sizes mixed in', () => {
  // bookcase
  inches('Measurements Max load/shelf 66 lb Width 31 1/2 " Depth 11 " Height 79 1/2 " Packaging 1 × BILLY Bookcase', 31.5, 11, 79.5);
  // desk: "shelf" belongs to the load line before, not to the width
  inches('Measurements Max. load 110 lb Max load/shelf 18 lb Width 43 3/4 " Depth 15 3/8 " Height 30 3/8 " Height under furniture 28 3/8 " Packaging 1 × KALLAX Desk 305.824.45 Width: 16 " Height: 6 ¾ " Length: 45 ¾ " Weight: 38 lb 9 oz', 43.75, 15.375, 30.375);
  // daybed: the first number belongs to the drawer, bed and mattress sizes follow
  inches('Measurements Height of drawer (inside) 7 1/8 " Length 78 3/8 " Width 41 3/8 " Height 32 5/8 " Drawer width (inside) 20 1/8 " Drawer depth (inside) 27 1/2 " Bed width 76 3/4 " Bed length 78 3/8 " Mattress length 74 1/2 " Mattress width 38 1/4 " Maximum load/drawer 44 lb', 78.375, 41.375, 32.625, 'HEMNES White Daybed Frame with 3 Drawers');
  // sleeper sectional
  inches('Measurements Depth 59 1/2 " Bed width 55 1/8 " Bed length 80 3/8 " Height including back cushions 33 7/8 " Backrest height 26 " Width 90 1/2 " Packaging This product comes as 5 packages. 1 × FRIHETEN Backrest 905.594.75 Width: 25 ¼ " Height: 10 ½ " Length: 81 ½ "', 90.5, 59.5, 33.875);
  // rug: feet and inches, pile and the rolled-up package are not the rug
  inches('Measurements Length 5 \' 11 " Width 3 \' 11 " Area 23.25 sq feet Pile length 1 ¼ " Surface density 5.24 oz/sq ft Packaging 1 × ÄRENDE Rug, high pile 106.050.75 Length: 48 " Weight: 8 lb 3 oz Diameter: 5 ½ "', 71, 47, undefined, 'ÄRENDE rug, high pile');
  // table
  inches('Measurements Height 29 1/2 " Length 47 1/4 " Width 31 1/2 " Packaging', 47.25, 31.5, 29.5);
});

test('Article: general dimensions, not the box', () => {
  inches('Specifications Style Mid-century modern General Dimensions 45"H x 63"W x 83"D Measure For Delivery Interior Frame Dimensions 60.5"W x 80"D Clearance 7.75" Weight (lbs) 90', 63, 83, 45, 'Lenia Queen Bed - White Oak');
  inches('General Dimensions 5\' x 8\' Measure For Delivery Pile 1/2" - Medium Weight (lbs) 29 SKU No. SKU495B Box Dimensions 7"H x 7"W x 61"L Care & Assembly', 60, 96, undefined, 'Texa 5 x 8 Rug - Vanilla Ivory');
});

test('Room & Board: 60"w 36"d 30"h runs', () => {
  inches('Item Number : 773002 Dimensions Overall: 60"w 36"d 30"h Top Thickness: 1.75" Apron Height: 3" Apron to Floor Height: 25.25" Space Between Legs: 53"w 32.5"d Leg Thickness: 3.5"w 1.75"d Delivery', 60, 36, 30);
  inches('Dimensions Overall: 76"w 102"d 45"h Headboard Height: 45" Footboard Height: 12" Floor to Bottom of Mattress: 10.5" Underbed Clearance: 2"h Mattress Space: 60.5"w 80.75"d Leg Thickness: 8” diam', 76, 102, 45, 'Kai Bed');
  inches('Dimensions Overall: 33"w 35"d 32"h Inside Width: 25" Arm Height: 25" Seat Height: 17" Seat Depth: 22" Leg Height: 1"', 33, 35, 32);
  // the size picker lists every option; the chosen one comes first
  inches('Size 5 options 76w 20d 33.5h Seven-Drawer Dresser Choose a Size 76w 20d 44.25h Nine-Drawer Dresser 76w 20d 33.5h Seven-Drawer Dresser 64w 20d 33.5h Seven-Drawer Dresser', 76, 20, 33.5);
  // the rug-size menu in the site header is not a size
  nothing('Outdoor Rugs By Size 10\'x14\' 9\'x12\' 8\'x10\' 6\'x9\' 5\'x8\' 3\'x5\' & Under Runners Custom Rugs', 'Corwin Dressers');
  inches('Width : 8\' Length : 10\' Pile Height : 1"', 120, 96, undefined, 'Hastings Shag Rugs');
});

test('Burrow: "L x D x H" with seat sizes before and the ottoman after', () => {
  inches('dimensions Product Dimensions Sit Depth 21" Seat Height 16" Leg Height 7.25" General Dimensions 91.5" L x 31" D x 31“ H Ottoman Dimensions 29.5" L x 29.5" D x 16" H\u200b Frame Height 26"', 91.5, 31, 31);
  inches('Bookshelf Dimensions 30" L x 13.5" W x 71" H Storage Cabinet Dimensions 27.5" L x 12.5" W x 13" H', 30, 13.5, 71);
  // a bed's length runs away from the wall
  inches('85" L x 64" W x 42.25" H', 64, 85, 42.25, 'Chorus Upholstered Bed');
});

test('Floyd: overall first, clearance and weight limit after', () => {
  inches('Dimensions Overall: 45” W x 86" L x 7.5” H Clearance: 6" Weight: 68 lb. Weight Limit: 550 lb.', 45, 86, 7.5, 'Platform Bed Frame with Headboard');
  inches('Dimensions Overall 124" W x 36.5" D x 27.4" H Seat Depth 26.5" Chaise Depth 52.8" Seat Height 14.5" Arm Height 23.3" Arm Width 11" Weight Limit 300 lb. per piece', 124, 36.5, 27.4);
  inches('Overall 24" H x 59.2" W x 13" D Top Shelf Surface 57.1" W x 12.7" D Shelf Surface 28.2" W x 12.7" D', 59.2, 13, 24);
});

test('Wayfair: seat block before the overall block', () => {
  inches('Product Dimensions Other Dimensions Seat 18.1\'\' H X 56.3\'\' W X 23.6\'\' D Overall Dimensions 32.28\'\' H X 65.8\'\' W X 32.3\'\' D Back Height - Seat to Top of Back 15.8\'\' H Overall Product Weight 71 lb.', 65.8, 32.3, 32.28);
  inches('Other Dimensions Overall Dimensions 30\'\' H X 78.7\'\' W X 35.4\'\' D Overall Product Weight 88.62 lb. Details Base Material Steel Seating Capacity 6', 78.7, 35.4, 30);
});

test('World Market: weight, parts and shipping size after the real one', () => {
  inches('Dimensions 52"W x 21"D x 31"H, 72.8 lbs. Leg height: 25.5"H Between legs: 47.7"W Drawers: 20"W x 12.8"D x 2"H each Shipping Dimensions: 56"W x 25"D x 12"H', 52, 21, 31);
  inches('29"W x 34.25"D x 36.25"H, 50 lbs. Seat: 21.25"W x 21"D Leg height: 9.5"H Floor to top of seat: 17.25"H', 29, 34.25, 36.25);
  inches('Dimensions 78"L x 48"W x 30"H, 242 lbs. Pedestal height: 28"H', 78, 48, 30, 'Gibson Oval Dining Table');
  const round = inches('Dimensions 59"Dia. x 31"H, 136 lbs. Pedestal height: 26"H', 59, 59, 31, 'Solebay Round Wood Dining Table');
  assert.equal(round.shape, 'round');
  // several bed sizes: the first is taken and named, the range gives the tallest setting
  const bed = inches('Twin: 44.5"W x 80"D x 54.5"-57.5"H, 99 lbs. Full: 59.5"W x 80"D x 54.5"-57.5"H, 108 lbs. Queen: 65.5"W x 85"D', 44.5, 80, 57.5, 'Linen Wingback Bryn Upholstered Bed');
  assert.match(bed.found, /^Twin/);
  // …unless the title says which
  inches('Twin: 44.5"W x 80"D x 57.5"H, 99 lbs. Full: 59.5"W x 80"D x 57.5"H, 108 lbs. Queen: 65.5"W x 85"D x 57.5"H', 65.5, 85, 57.5, 'Bryn Queen Bed');
});

test('Raymour & Flanigan, La-Z-Boy, Albany Park, Rooms To Go, Sabai, EQ3, Zinus', () => {
  inches('Free Shipping Add To Cart Dimensions L: 48" x W: 19" x H: 34" Description Six spacious drawers', 48, 19, 34, 'Berkley Double Dresser');
  inches('Dimensions L: 80" x W: 47" x H: 47"', 47, 80, 47, 'Sheridan Wingback Bed');
  inches('Dimensions & Weight Overall Dimensions (in.) 33W x 38.5D x 41H Arm Height 23.5 in. Fully Extended 66 in. Weight 105 lb. Body Width 33 in. Body Depth 38.5 in. Body Height 41 in. Seat Width 19 in. Seat Depth 21.5 in.', 33, 38.5, 41);
  inches('Dimensions Overall Dimensions: 113" L X 80" D X 24" H Seat Height: 19" Seat Depth with Back Cushion: 25" Seat Width: 33" Arm: 7" W x 24" H', 113, 80, 24);
  inches('Dimensions Overall (in.) 47.25"w x 47.25"d x 31.00"h Customer Reviews ( 4.8 )', 47.25, 47.25, 31);
  inches('It measures H 32.5" × L 90" × D 34", with a 23" seat depth and 16" seat height.', 90, 34, 32.5);
  inches('Measurements Double: 57" w x 85" d x 35" h Queen: 64" w x 90" d x 35" h King: 80" w x 90" d x 35" h Slat Spacing: 2.6"', 57, 85, 35, 'The Oma Bed');
  inches('queen size dimensions shown. Measures 60 inches wide, 80 inches long, 37 inches high, and 20.4 inch footboard.', 60, 80, 37, 'Suzanne Platform Bed Frame');
});

test('Poly & Bark, Lulu and Georgia: two values for one side', () => {
  inches('Product Dimensions: 86"W x 35.75"D (Closed) - 88.5"D (Open) x 32"H Seating Dimensions: 69.5"W x 24"D x 19"H Clearance: 2"H Mattress Dimensions: 60"W x 72”L x 5”H', 86, 35.75, 32);
  inches('Dimensions | Overall Dimensions | 63"-83"W x 35.5"D x 30"H | 111 lbs', 83, 35.5, 30);
  inches('Overall Dimensions 83"W x 94"D x 35.5"H Product Weight 157 lbs Headboard Dimensions 83"W x 10"D x 35.5"H Mattress Cavity 81"W x 77"D x 1.5"H Side Rail Height 9"', 83, 94, 35.5, 'Clario Bed');
});

test('Walmart: sizes in the feature bullets', () => {
  inches('Features 6 spacious drawers (13.3"W x 21.3"L x 5.2"H) to store clothes. The dresser dimensions (47"L x 16"W x 30"H) fit perfectly in bedrooms', 47, 16, 30);
  const table = inches('Sized for Small Spaces: Measures 35.43 inches in diameter and accommodates 2 to 4 people comfortably', 35.43, 35.43, undefined, 'AsterOutdoor 35.43 Inch Round Dining Table');
  assert.equal(table.shape, 'round');
  // only a seat size on the page → say nothing rather than call the seat the sofa
  nothing('Extra large seat: 21 D*24 W seat size will not feel cramped at all even for a 300 lb person.', '106" Corduroy Sofa');
  // the spec table lives in the page data as name/value pairs (the fetched pages had only the part rows;
  // the "Assembled Product Dimensions" row is Walmart's usual wording, added by hand)
  const specs = (rows: string) => page(`<title>Sofa</title><script id="__NEXT_DATA__" type="application/json">{"specifications":[${rows}]}</script>`);
  const part = specs('{"name":"Seat width","value":"35 in"},{"name":"Seat back height","value":"28.35 in"},{"name":"Arm height","value":"10.24 in"}');
  assert.deepEqual([part.w, part.d, part.h], [undefined, undefined, undefined]);
  const s = specs('{"name":"Seat back height","value":"28.35 in"},{"name":"Assembled Product Dimensions (L x W x H)","value":"106.00 x 60.00 x 28.00 Inches"},{"name":"Arm height","value":"10.24 in"}');
  near(s.w, 106 * 2.54); near(s.d, 60 * 2.54); near(s.h, 28 * 2.54);
});

test('Target: size only in the page data, as "(H) x (W) x (D)"', () => {
  const html = (bullets: string) => `<title>TV Stand</title><div id="root"></div><script>window.__DATA__ = {"product_description":{"bullet_descriptions":[${bullets}]},"package_dimensions":{"depth":44.09,"height":7.1,"width":20.5,"dimension_unit_of_measure":"INCH"}}</script>`;
  const r = page(html('"\\u003cB\\u003eDimensions (Overall):\\u003c/B\\u003e 6.5 Inches (H) x 23.75 Inches (W) x 15.75 Inches (D)","\\u003cB\\u003eWeight:\\u003c/B\\u003e 15.75 Pounds"'));
  near(r.w, 23.75 * 2.54); near(r.d, 15.75 * 2.54); near(r.h, 6.5 * 2.54);
  // seller swapped width and depth on an 80 inch TV stand
  const s = page(html('"\\u003cB\\u003eDimensions (Overall):\\u003c/B\\u003e 18.5 inches (H) x 13.78 inches (W) x 80 inches (D)","\\u003cB\\u003eSeat Dimensions:\\u003c/B\\u003e 21 inches [W], 19 inches [D], \\u0026 22 inches [floor to seat top]"'));
  near(s.w, 80 * 2.54); near(s.d, 13.78 * 2.54); near(s.h, 18.5 * 2.54);
});

test('Castlery, Thuma: size inside JSON that is itself inside a script string', () => {
  const c = page('<title>Dawson Sofa | Castlery US</title><p>Dimensions &amp; product details</p><script>self.__next_f.push([1,"a:{\\"product_dimensions\\":[{\\"name\\":\\"general_dimensions\\",\\"presentation\\":\\"Dimension\\",\\"value\\":\\"W89.8\\\\\\" x D44.9\\\\\\" x H31.9\\\\\\"\\",\\"is_public\\":true},{\\"name\\":\\"armrest_height\\",\\"presentation\\":\\"Armrest height\\",\\"value\\":\\"24.4\\\\\\" (floor to arm)\\"},{\\"name\\":\\"packaging_dimensions\\",\\"presentation\\":\\"Packaging dimensions\\",\\"value\\":\\"2 boxes\\"}]}"])</script>');
  near(c.w, 89.8 * 2.54); near(c.d, 44.9 * 2.54); near(c.h, 31.9 * 2.54);
  // three widths on one page: the title says which
  const t = page('<title>84&quot; Essential Sofa | Thuma</title><script>window.__reactRouterContext.streamController.enqueue("[{\\"_1\\":2},\\"Inside seating: 78\\\\\\" W x 28\\\\\\" D\\",[],\\"Overall: 96\\\\\\" W x 37\\\\\\" D x 27\\\\\\" H\\",[],\\"96\\\\\\" Essential Sofa:\\",[],\\"Inside seating: 66\\\\\\" W x 28\\\\\\" D\\",[],\\"Overall: 84\\\\\\" W x 37\\\\\\" D x 27\\\\\\" H\\",[],\\"84\\\\\\" Essential Sofa:\\",[]]")</script>');
  near(t.w, 84 * 2.54); near(t.d, 37 * 2.54); near(t.h, 27 * 2.54);
});

test('page data: JSON-LD sizes are read, loose numbers and other products are not', () => {
  // IKEA's JSON-LD
  const i = page('<title>KIVIK sofa</title><script type="application/ld+json">{"@context":"https://schema.org/","@type":"Product","color":"black","depth":"37 3/8 \\"","description":"KIVIK Sofa","height":"32 5/8 \\"","width":"89 3/8 \\""}</script>');
  near(i.w, 227.01); near(i.d, 94.93); near(i.h, 82.87);
  // Article's JSON-LD (schema.org QuantitativeValue); the picture's width and height are not the product's
  const a = page('<title>Texa Rug</title><script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Texa 5 x 8 Rug","image":{"@type":"ImageObject","width":1200,"height":630},"width":{"@type":"QuantitativeValue","value":96,"unitCode":"INH","unitText":"in"},"depth":{"@type":"QuantitativeValue","value":60,"unitCode":"INH","unitText":"in"},"height":{"@type":"QuantitativeValue","value":0.5,"unitCode":"INH","unitText":"in"}}</script>');
  near(a.w, 96 * 2.54); near(a.d, 60 * 2.54); near(a.h, 0.5 * 2.54);
  const q = page('<title>Desk</title><script type="application/ld+json">[{"@type":"Product","width":{"@type":"QuantitativeValue","value":"140","unitCode":"CMT"},"depth":{"@type":"QuantitativeValue","value":60,"unitCode":"CMT"},"height":{"@type":"QuantitativeValue","unitCode":"CMT","value":75}}]</script>');
  near(q.w, 140); near(q.d, 60); near(q.h, 75);
  const pic = page('<title>Lamp</title><script type="application/ld+json">{"@type":"Product","image":{"@type":"ImageObject","width":"1200 px","height":"630 px"}}</script>');
  assert.deepEqual([pic.w, pic.d, pic.h], [undefined, undefined, undefined]);
  // IKEA pages also carry the package sizes of other products, and ad code carries width/height: neither is the product
  const junk = page('<title>ÄRENDE rug</title><script>window.x = {"items":[{"label":"Width","key":"width","value":"19 cm"},{"label":"Height","key":"height","value":"7 cm"},{"label":"Length","key":"length","value":"22 cm"}],"ad":{"width":300,"height":250,"dimension":"300x250"}}</script>');
  assert.deepEqual([junk.w, junk.d, junk.h], [undefined, undefined, undefined]);
  // visible text wins over data, and a script cut off by the size limit does not leak into the text
  const v = page('<title>Table</title><p>Overall: 60"W x 36"D x 30"H</p><script>var s = {"note":"Dimensions: 10\\" W x 10\\" D x 10\\" H"}; var cut = "Width: 99 in Depth: 99 in');
  near(v.w, 152.4); near(v.d, 91.44); near(v.h, 76.2);
});

test('rugs: feet, title sizes and size menus', () => {
  inches('Rug size: 5\'3" x 7\'7"', 63, 91, undefined, 'Area Rug');
  // title only (Crate & Barrel style "… area rug 6x9")
  const r = parseDims('Lodi Wool Area Rug 6x9 . Hand-tufted wool. Shop now.', 'Lodi Wool Area Rug 6x9');
  near(r.w, 6 * 30.48); near(r.d, 9 * 30.48);
  // Ruggable / World Market: a menu of sizes with nothing saying which one this is
  nothing('SIZE 6\'x9\' Area 2\'x3\' 3\'x5\' 4\'x6\' 5\'x7\' 6\'x9\' 8\'x10\' 9\'x12\' Runners 2.5\'x7\' 2.5\'x10\' Round 6\' Round 8\' Round Size Guide', 'Lydia Garland Flatwoven Rug');
  nothing('Shop All Rugs New Rugs Area Rugs 9\' X 12\' Rugs 8\' X 10\' Rugs 6\' X 9\' Rugs 5\' X 8\' Rugs', 'Beso Round Jute Rug');
  // Castlery: W and L
  inches('Dimension | W5\' x L8\'', 96, 60, undefined, 'Topia Area Rug');
});

test('a size typed or pasted by hand needs no units or heading', () => {
  inches('84 x 36 x 32', 84, 36, 32);
  inches('grey sofa 84 x 36', 84, 36);
  inches('84W 36D 32H', 84, 36, 32);
  check('desk 140 x 60 x 75 cm', 140, 60, 75);
  inches('rug 5x8', 60, 96, undefined, 'rug 5x8');
});

test('never mistakes these for the size of the furniture', () => {
  nothing('Package Dimensions: 80 x 30 x 12 inches. Weight 100 lb');
  nothing('Shipping Dimensions: 60"W x 20"D x 10"H');
  nothing('Box Dimensions 7"H x 7"W x 61"L');
  nothing('Mattress Dimensions: 60"W x 80"L x 10"H', 'Queen bed');
  nothing('Seat Depth 26.5" Seat Height 14.5" Arm Height 23.3" Arm Width 11" Leg Height 7.25"');
  nothing('Screen 1920 x 1080 and a 2 x 4 frame');
  nothing('Model H12336 in 300 D polyester with a 60 W bulb, id 95ea-16d7ec');
  nothing('Fits TVs up to 65". Holds 100 lbs. Weight limit: 300 lb.', 'TV Stand');
  nothing('Number of Drawers: 6 Weight: 120 lb Warranty Length 1 Year');
});

test('other wordings: headers, metric pairs, feet, single letters (patterns, not fetched pages)', () => {
  inches('Item Dimensions LxWxH 84 x 36 x 32 inches', 84, 36, 32);
  inches('Dimensions (W x D x H): 84 x 36 x 32 in', 84, 36, 32);
  inches('Assembled Depth (in.) 35.5 in Assembled Height (in.) 34 in Assembled Width (in.) 84 in Seat Depth (in.) 22 in Arm Height (in.) 25 in', 84, 35.5, 34);
  inches('Overall: 84" wide x 40" deep x 35" high', 84, 40, 35);
  inches('H 32" W 84" D 36"', 84, 36, 32);
  check('Dimensions H83 x W228 x D95cm', 228, 95, 83);
  inches('Width: 84" (213 cm) Depth: 36" (91 cm) Height: 32" (81 cm)', 84, 36, 32);
  inches('Overall Dimensions: 84"W x 36"D x 32"H (213cm x 91cm x 81cm)', 84, 36, 32);
  check('Size: 213 cm (84") W x 91 cm (36") D', 213, 91);
  inches('Product Dimensions 7 ft. 2 in. W x 3 ft. D x 2 ft. 8 in. H', 86, 36, 32);
  inches('Weight limit: 300 lb. Seats 3. Width: 84 Depth: 36 Height: 32', 84, 36, 32);
  inches('Number of Drawers 6 Width 60 in Depth 18 in Height 34 in', 60, 18, 34);
  inches('Table: 72"L x 36"W x 30"H. Chairs: 18"W x 22"D x 38"H', 72, 36, 30);
  inches('Extends from 60" to 84" wide, 40" deep, 30" high', 84, 40, 30);
});

test('a piece typed in plain words gets its size and shape', async () => {
  const say = (t: string) => parseDims(t, t);
  const r = (v?: number) => Math.round((v ?? 0) / 2.54);
  let d = say('L shaped couch that is 110 wide by 85 long by 34 tall');
  assert.deepEqual([d.shape, r(d.w), r(d.d), r(d.h)], ['L', 110, 85, 34]);
  d = say('L couch 9 ft wide, 7 feet deep');
  assert.deepEqual([d.shape, r(d.w), r(d.d)], ['L', 108, 84]);
  d = say('desk 150 cm wide and 70 cm deep');
  assert.deepEqual([d.shape, Math.round(d.w!), Math.round(d.d!)], ['rect', 150, 70]);
  d = say('round table 48');
  assert.deepEqual([d.shape, r(d.w), r(d.d)], ['round', 48, 48]);
  d = say('queen bed 60 x 80');
  assert.deepEqual([r(d.w), r(d.d)], [60, 80]);
  const { outline } = await import('../src/measure/shape.ts');
  assert.deepEqual(outline({ w: 280, h: 215, shape: 'L' }), [0, 0, 280, 0, 280, 95, 95, 95, 95, 215, 0, 215]);
  assert.deepEqual(outline({ w: 280, h: 215, shape: 'L', arm: 120 }), [0, 0, 280, 0, 280, 120, 120, 120, 120, 215, 0, 215], 'a set arm depth is used');
  assert.equal(outline({ w: 100, h: 60, shape: 'L', arm: 500 })[5], 54, 'an arm cannot swallow the whole piece');
  assert.deepEqual(outline({ w: 280, h: 215, shape: 'L', flip: true }), [0, 0, 280, 0, 280, 215, 185, 215, 185, 95, 0, 95]);
});
