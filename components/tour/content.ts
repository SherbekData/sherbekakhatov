import type { Language } from '@/lib/translations';

// Umumiy manzaradagi nuqtalar (menyuda shu tartibda turadi)
export const anchorIds = ['restaurant', 'rooms', 'pool', 'garden', 'underground'] as const;
export type AnchorId = (typeof anchorIds)[number];

export const roomIds = ['standard', 'suite', 'president'] as const;
export type RoomId = (typeof roomIds)[number];

export type PlaceId = Exclude<AnchorId, 'rooms'> | RoomId;

// Manzara suratidagi o'rni: x, y piksel va chuqurlik (0 = uzoq, 1 = yaqin)
export const anchors: Record<AnchorId, readonly [x: number, y: number, depth: number]> = {
  restaurant: [1025, 852, 0.458],
  rooms: [1182, 968, 0.441],
  pool: [1600, 1135, 0.53],
  garden: [1775, 830, 0.197],
  underground: [1958, 1018, 0.39],
};

export type Shot = {
  file: string;
  width: number;
  height: number;
  /** Suratning gorizontal ko'rish burchagi, gradus */
  fov: number;
  /** Eng uzoq va eng yaqin nuqta masofasining nisbati */
  range: number;
  /** O'rtacha chuqurlik (0..1) */
  mid: number;
  /** Boshlang'ich burilish: -1 chap chet, 1 o'ng chet */
  start: number;
};

const shot = (
  file: string,
  width: number,
  height: number,
  fov: number,
  range: number,
  mid: number,
  start: number
): Shot => ({ file, width, height, fov, range, mid, start });

// Suratlar public/tour/v1 papkasida: "-depth" shu suratning chuqurlik xaritasi, "-m" telefon uchun
// yengil nusxasi. Suratni almashtirsangiz, ikkalasini ham o'sha suratdan qayta oling.
export const shots: Record<PlaceId, readonly Shot[]> = {
  restaurant: [
    shot('restaurant-1', 1920, 1280, 74, 6, 0.27, 0.1),
    shot('restaurant-2', 1920, 1280, 74, 9, 0.19, 0.1),
    shot('restaurant-3', 1920, 1280, 74, 9, 0.15, -0.1),
  ],
  pool: [
    shot('pool-1', 1920, 1438, 74, 9, 0.12, 0.1),
    shot('pool-2', 1920, 1438, 70, 1.5, 0.27, 0),
    shot('pool-3', 1920, 1279, 60, 5, 0.07, 0),
  ],
  garden: [
    shot('garden-1', 1920, 1280, 74, 7, 0.21, -0.1),
    shot('garden-2', 1920, 1280, 74, 9, 0.07, 0.2),
    shot('garden-3', 1920, 1280, 74, 7, 0.28, 0),
  ],
  underground: [
    shot('underground-1', 1920, 1280, 74, 6, 0.25, -0.35),
    shot('underground-2', 1920, 1280, 74, 7, 0.22, -0.5),
    shot('president-1', 1280, 853, 80, 3.6, 0.2, 0),
  ],
  standard: [
    shot('standard-1', 1280, 960, 84, 3.6, 0.48, -0.25),
    shot('standard-2', 1280, 960, 84, 3.6, 0.16, -0.2),
    shot('standard-3', 1280, 960, 84, 3, 0.1, 0.2),
  ],
  suite: [
    shot('suite-1', 1280, 830, 84, 3.6, 0.08, 0.05),
    shot('suite-2', 1280, 827, 84, 3.6, 0.08, 0.3),
    shot('suite-3', 1280, 960, 84, 3.6, 0.33, 0.1),
  ],
  president: [
    shot('president-1', 1280, 853, 80, 3.6, 0.2, 0),
    shot('president-2', 1280, 853, 84, 3.6, 0.07, 0.35),
    shot('president-3', 1280, 960, 84, 3.6, 0.12, 0.1),
  ],
};

export const isRoom = (id: PlaceId): id is RoomId => (roomIds as readonly string[]).includes(id);
export const isPlace = (id: string): id is PlaceId => id in shots;

/** Menyudagi qaysi band faol */
export const menuAnchor = (id: PlaceId): AnchorId => (isRoom(id) ? 'rooms' : id);
/** Kamera qaysi nuqtaga uchadi: prezident xonasi yer ostida */
export const flightAnchor = (id: PlaceId): AnchorId => (id === 'president' ? 'underground' : menuAnchor(id));
/** Menyu bandi qaysi joyni ochadi */
export const anchorPlace = (id: AnchorId): PlaceId => (id === 'rooms' ? 'standard' : id);

type TourCopy = {
  title: string;
  lead: string;
  hint: string;
  scene: string;
  placesLabel: string;
  season: string;
  summer: string;
  winter: string;
  overview: string;
  back: string;
  previous: string;
  next: string;
  seePresident: string;
  menu: Record<AnchorId, string>;
  menuShort: Partial<Record<AnchorId, string>>;
  rooms: Record<RoomId, string>;
  text: Record<Exclude<PlaceId, 'standard' | 'suite'>, string>;
  size: Record<RoomId, string>;
};

export const tourCopy: Record<Language, TourCopy> = {
  uz: {
    title: 'Shahrisabz tog‘laridagi kurort',
    lead: '1 500 metr balandlikda, 500 gektar bog‘ ichida.',
    hint: 'Manzarani suring yoki joyni tanlang.',
    scene: 'Miraki Gardens binosi, hovuzi va orqasidagi tog‘lar',
    placesLabel: 'Kurort joylari',
    season: 'Fasl',
    summer: 'Yoz',
    winter: 'Qish',
    overview: 'Umumiy manzara',
    back: 'Orqaga',
    previous: 'Oldingi surat',
    next: 'Keyingi surat',
    seePresident: 'Prezident lyuksini ko‘rish',
    menu: {
      restaurant: 'Restoran',
      rooms: 'Xonalar',
      pool: 'Hovuz',
      garden: 'Bog‘',
      underground: 'Yer osti xonalari',
    },
    menuShort: { underground: 'Yer osti' },
    rooms: { standard: 'Standart', suite: 'Lyuks', president: 'Prezident lyuksi' },
    text: {
      restaurant: '120 o‘rinli restoran. Shisha zal va ochiq terrasadan tog‘lar ko‘rinib turadi.',
      pool: 'Ochiq hovuz va shezlonglar. Suv bo‘yidan tepaliklar ko‘rinib turadi.',
      garden: 'Ko‘prikli hovuzcha, tepalik bo‘ylab ekilgan bog‘lar, ochiq osmon ostidagi ekran va gulxan joyi.',
      underground: 'Tepalik bag‘riga qurilgan tosh uylar. Harorat tabiiy saqlanadi.',
      president: 'Yer ostidagi alohida xona: gulzorli ichki hovli, yotoqxona va kinozal.',
    },
    size: { standard: '30 m², 2 kishi', suite: '40 m², 2 kishi', president: '55 m², 4 kishi' },
  },
  ru: {
    title: 'Курорт в\u00a0горах Шахрисабза',
    lead: '1 500 метров над уровнем моря, 500 гектаров садов.',
    hint: 'Проведите по панораме или выберите место.',
    scene: 'Здание Miraki Gardens, бассейн и горы на заднем плане',
    placesLabel: 'Места курорта',
    season: 'Время года',
    summer: 'Лето',
    winter: 'Зима',
    overview: 'Общий вид',
    back: 'Назад',
    previous: 'Предыдущее фото',
    next: 'Следующее фото',
    seePresident: 'Посмотреть президентский номер',
    menu: {
      restaurant: 'Ресторан',
      rooms: 'Номера',
      pool: 'Бассейн',
      garden: 'Сад',
      underground: 'Подземные номера',
    },
    menuShort: { underground: 'Подземные' },
    rooms: { standard: 'Стандарт', suite: 'Люкс', president: 'Президентский' },
    text: {
      restaurant: 'Ресторан на 120 мест. Из стеклянного зала и с открытой террасы видны горы.',
      pool: 'Открытый бассейн с шезлонгами и видом на холмы.',
      garden: 'Пруд с мостиком, сады на склонах, экран под открытым небом и место для костра.',
      underground: 'Каменные дома, встроенные в холм. Внутри держится естественная температура.',
      president: 'Отдельный подземный номер: внутренний дворик с цветами, спальня и кинозал.',
    },
    size: { standard: '30 м², 2 гостя', suite: '40 м², 2 гостя', president: '55 м², 4 гостя' },
  },
  en: {
    title: 'A resort in the Shahrisabz mountains',
    lead: '1,500 metres up, among 500 hectares of gardens.',
    hint: 'Drag the view or pick a place.',
    scene: 'The Miraki Gardens building and pool with mountains behind',
    placesLabel: 'Places at the resort',
    season: 'Season',
    summer: 'Summer',
    winter: 'Winter',
    overview: 'Overview',
    back: 'Back',
    previous: 'Previous photo',
    next: 'Next photo',
    seePresident: 'See the President Suite',
    menu: {
      restaurant: 'Restaurant',
      rooms: 'Rooms',
      pool: 'Pool',
      garden: 'Garden',
      underground: 'Underground rooms',
    },
    menuShort: { underground: 'Underground' },
    rooms: { standard: 'Standard', suite: 'Suite', president: 'President Suite' },
    text: {
      restaurant: 'A 120-seat restaurant. The glass hall and open terrace both look out to the mountains.',
      pool: 'An open-air pool with sun loungers and a view of the hills.',
      garden: 'A pond with a footbridge, orchards on the slopes, an open-air screen and a fire pit.',
      underground: 'Stone houses built into the hillside, where the temperature stays naturally even.',
      president: 'A separate underground suite: a flowering inner courtyard, a bedroom and a cinema room.',
    },
    size: { standard: '30 m², 2 guests', suite: '40 m², 2 guests', president: '55 m², 4 guests' },
  },
};

// Fasl slayderining yo'lagi: kurort ortidagi haqiqiy tog' tizmasi (0 = cho'qqi, 1 = etak)
export const ridge = [
  107, 110, 105, 107, 112, 123, 128, 113, 101, 88, 88, 87, 80, 79, 84, 80, 82, 82, 91, 99, 101, 98, 86, 89, 79, 70, 65,
  73, 72, 79, 83, 84, 83, 88, 91, 93, 86, 80, 64, 55, 46, 39, 42, 35, 24, 11, 9, 16, 23, 29, 38, 43, 44, 45, 48, 51,
  55, 61, 67, 74, 85, 91, 89, 89,
].map((y) => (y - 9) / 119);
