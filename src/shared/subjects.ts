/** What people draw blind. Each part has a place on the 900 by 600 game sheet: left, top, right, bottom. */
export type Part = [name: string, x0: number, y0: number, x1: number, y1: number];
export interface Subject { name: string; parts: Part[] }
export const SUBJECTS: Subject[] = [
  { name: 'a dragon', parts: [['head', -400, -270, -120, -30], ['body', -160, -110, 180, 130], ['legs', -150, 100, 190, 280], ['tail', 160, -60, 420, 200], ['wings', -110, -285, 200, -90], ['fire', -430, -60, -250, 130]] },
  { name: 'a robot', parts: [['head', -130, -285, 130, -100], ['body', -160, -110, 160, 120], ['legs', -160, 110, 160, 285], ['left arm', -390, -110, -140, 130], ['right arm', 140, -110, 390, 130], ['antenna', -390, -285, -120, -120]] },
  { name: 'a monster on holiday', parts: [['head', -140, -285, 140, -70], ['belly', -170, -80, 170, 120], ['feet', -180, 110, 180, 285], ['left arm', -400, -120, -150, 120], ['ice cream', 150, -160, 400, 110], ['sun', 210, -285, 420, -150]] },
  { name: 'a cat in a car', parts: [['cat', -150, -280, 150, -60], ['car', -330, -80, 330, 130], ['wheels', -300, 110, 300, 285], ['tail', 140, -270, 330, -70], ['smoke', 320, -30, 440, 180], ['road signs', -440, -270, -210, -70]] },
  { name: 'a flying house', parts: [['roof', -230, -285, 230, -100], ['walls', -200, -110, 200, 110], ['rocket engines', -220, 100, 220, 285], ['left wing', -430, -110, -180, 90], ['right wing', 180, -110, 430, 90], ['chimney', 190, -285, 330, -110]] },
  { name: 'a chai stall', parts: [['roof', -320, -285, 320, -120], ['counter', -300, 40, 300, 190], ['kettle', -130, -130, 130, 50], ['customer', 170, -120, 420, 280], ['cook', -420, -130, -150, 60], ['stools', -300, 180, 160, 285]] },
  { name: 'an octopus chef', parts: [['hat', -140, -285, 140, -130], ['face', -190, -140, 190, 70], ['tentacles', -330, 60, 330, 285], ['pan', -430, -120, -190, 70], ['spoon', 190, -200, 430, 60], ['steam', -420, -285, -170, -120]] },
  { name: 'a snowman in summer', parts: [['head', -110, -285, 110, -100], ['belly', -160, -110, 160, 110], ['melting bottom', -230, 100, 230, 285], ['left arm', -390, -160, -140, 40], ['umbrella', 130, -270, 420, 60], ['sunglasses stand', 210, 60, 430, 280]] },
  { name: 'a camel at a wedding', parts: [['head', -400, -270, -160, -30], ['humps', -180, -200, 210, 40], ['legs', -170, 30, 210, 285], ['tail', 190, -110, 400, 130], ['turban', -400, -285, -150, -180], ['drum', -440, 40, -190, 270]] },
];
export const wordsFor = (names: string[]) => (names.length < 2 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
