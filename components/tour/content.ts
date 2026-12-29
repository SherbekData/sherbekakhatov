import type { Language } from '@/lib/translations';
import type { StationId } from './scene';

// Birinchi ekrandagi joylar, kamera ko'rinishlari va uch tildagi yozuvlar.
// Suratlar public/tour/v3/photos papkasida, har biri ikki o'lchamda: "-1280" va "-2200".
// Surat almashsa papkani v4 qilib nomlang (scene.ts, tour.tsx): brauzer eskisini bir yil saqlaydi.

export const placeIds = ['restaurant', 'rooms', 'pool', 'garden', 'president', 'cinema', 'houses'] as const;
export type PlaceId = (typeof placeIds)[number];

export const isPlace = (id: string): id is PlaceId => (placeIds as readonly string[]).includes(id);

/** Kamera qaysi stansiyadan suratning qaysi nuqtasiga (u, v) qaraydi */
type Shot = {
  station: StationId;
  u: number;
  v: number;
  /** Ko'rish kengligi, gradus */
  angle: number;
  /** Nishongacha masofa, metr */
  range: number;
};

type Place = {
  /** Belgining o'rni, metr */
  at: readonly [x: number, y: number, z: number];
  /** Belgi faqat shu tomondan qaralganda ko'rinadi: yo'nalish va burchakning kosinusi */
  facing?: readonly [x: number, y: number, limit: number];
  shot: Shot;
  photos: readonly string[];
};

export const places: Record<PlaceId, Place> = {
  restaurant: {
    at: [3, 8, 12.6],
    shot: { station: 'above', u: 0.28, v: 0.6, angle: 15.5, range: 72 },
    photos: ['restaurant-1', 'restaurant-2', 'restaurant-3'],
  },
  rooms: {
    at: [14, -3.6, 6.2],
    facing: [0.25, -0.97, -0.05],
    shot: { station: 'hotel', u: 0.46, v: 0.66, angle: 14, range: 190 },
    photos: ['room-5', 'room-6', 'room-1', 'room-2', 'room-3', 'room-4'],
  },
  pool: {
    at: [2.5, -20.5, -0.3],
    facing: [-0.3, -0.95, -0.55],
    shot: { station: 'pool', u: 0.5, v: 0.64, angle: 48, range: 18 },
    photos: ['pool-1', 'pool-2', 'pool-3'],
  },
  garden: {
    at: [21.5, -11.2, 1.3],
    facing: [0.2, -0.98, -0.75],
    shot: { station: 'above', u: 0.47, v: 0.53, angle: 13, range: 105 },
    photos: ['garden-1', 'garden-2', 'garden-3'],
  },
  president: {
    at: [32, -36, 3.8],
    facing: [-0.6, -0.8, -0.25],
    shot: { station: 'poolside', u: 0.645, v: 0.475, angle: 24, range: 69 },
    photos: ['president-1', 'president-2', 'president-3', 'president-4'],
  },
  cinema: {
    at: [44, -60, 2.4],
    facing: [0, -1, -0.8],
    shot: { station: 'cinema', u: 0.56, v: 0.58, angle: 40, range: 25 },
    photos: ['cinema-1', 'cinema-2'],
  },
  houses: {
    at: [65, -80, 8.8],
    facing: [-0.75, 0.66, -0.35],
    shot: { station: 'above', u: 0.55, v: 0.33, angle: 12.5, range: 150 },
    photos: ['house-1', 'house-2', 'house-3'],
  },
};

/** Umumiy ko'rinishlar. narrow va wide: tik va keng ekran uchun [u, v, ko'rish kengligi] */
export const viewpoints = [
  { station: 'valley', narrow: [0.27, 0.6, 10.5], wide: [0.42, 0.62, 23], range: 345, isSkyLight: true },
  { station: 'estate', narrow: [0.36, 0.47, 44], wide: [0.5, 0.55, 66], range: 85, isSkyLight: true },
  { station: 'hotel', narrow: [0.53, 0.56, 19], wide: [0.47, 0.6, 24], range: 190, isSkyLight: true },
  { station: 'poolside', narrow: [0.42, 0.53, 44], wide: [0.585, 0.52, 58], range: 45, isSkyLight: true },
  { station: 'above', narrow: [0.6, 0.52, 10.4], wide: [0.5, 0.52, 26], range: 100, isSkyLight: false },
] as const satisfies readonly {
  station: StationId;
  narrow: readonly [u: number, v: number, angle: number];
  wide: readonly [u: number, v: number, angle: number];
  range: number;
  /** Tepada yorug' osmon: menyu va sarlavha to'q rangda yoziladi */
  isSkyLight: boolean;
}[];

export const SUMMER_VIEW = 1;
export const WINTER_VIEW = 2; // qishki surat shu yerdan olingan suratga mos

type PlaceCopy = {
  name: string;
  text: string;
  /** Suratlarning izohlari, places.photos tartibida */
  photos: readonly string[];
  /** Bron qilinadigan xonalar */
  rooms?: readonly { name?: string; size: string }[];
};

type TourCopy = {
  title: string;
  lead: string;
  hint: string;
  loading: string;
  noScene: string;
  scene: string;
  placesLabel: string;
  viewpointsLabel: string;
  viewpoints: readonly string[];
  season: string;
  summer: string;
  winter: string;
  overview: string;
  photosLabel: string;
  enlarge: string;
  close: string;
  places: Record<PlaceId, PlaceCopy>;
};

export const tourCopy: Record<Language, TourCopy> = {
  uz: {
    title: 'Shahrisabz tog‘laridagi kurort',
    lead: '1 500 metr balandlikda, 500 gektar bog‘ ichida.',
    hint: 'Suring: mehmonxona aylanadi',
    loading: '3D ko‘rinish tayyorlanmoqda',
    noScene: 'Bu brauzer 3D ko‘rsata olmadi. Joylarni suratda ko‘ring.',
    scene: 'Miraki Gardens mehmonxonasining 3D ko‘rinishi. Aylantirish uchun suring yoki strelkalarni bosing.',
    placesLabel: 'Mehmonxona joylari',
    viewpointsLabel: 'Ko‘rinishlar',
    viewpoints: ['Tog‘lar etagida', 'Butun hudud', 'Mehmonxona', 'Hovuz tomoni', 'Yuqoridan'],
    season: 'Fasl',
    summer: 'Yoz',
    winter: 'Qish',
    overview: 'Umumiy ko‘rinish',
    photosLabel: 'Suratlar',
    enlarge: 'kattalashtirish',
    close: 'Yopish',
    places: {
      restaurant: {
        name: 'Restoran',
        text: '120 o‘rinli restoran. Shisha zal va ochiq terrasadan tog‘lar ko‘rinib turadi.',
        photos: ['Restoran terrasasi', 'Shisha zal', 'Tomdagi zal'],
      },
      rooms: {
        name: 'Xonalar',
        text: 'Yorug‘ xonalar va tog‘ manzarali balkonlar.',
        photos: [
          'Standart xona',
          'Standart xona, boshqa tomondan',
          'Yotoqxona',
          'Lyuks yotoqxonasi',
          'Lyuksning yashash xonasi',
          'Hammom',
        ],
        rooms: [
          { name: 'Standart', size: '30 m², 2 kishi' },
          { name: 'Lyuks', size: '40 m², 2 kishi' },
        ],
      },
      pool: {
        name: 'Hovuz',
        text: 'Ochiq hovuz va shezlonglar. Suv bo‘yidan tepaliklar ko‘rinib turadi.',
        photos: ['Hovuz yuqoridan', 'Hovuz va bino', 'Kechki hovuz'],
      },
      garden: {
        name: 'Bog‘',
        text: 'Ko‘prikli hovuzcha, sun’iy g‘or va tepalik bo‘ylab ekilgan bog‘lar.',
        photos: ['Ko‘prik va hovuzcha', 'Tepalikdagi bog‘', 'Gulli ayvon'],
      },
      president: {
        name: 'Prezident lyuksi',
        text: 'Yashil tepalik ostidagi alohida xona: gulzorli ichki hovli, yotoqxona va kinozal.',
        photos: ['Gulzorli ichki hovli', 'Yotoqxona', 'Katta karavot', 'Kinozal'],
        rooms: [{ size: '55 m², 4 kishi' }],
      },
      cinema: {
        name: 'Ochiq kinoteatr',
        text: 'Ochiq osmon ostidagi katta ekran, yumshoq o‘rindiqlar va gulxan joyi.',
        photos: ['Gulxan va ekran', 'Kinoteatr yuqoridan'],
      },
      houses: {
        name: 'Tosh uylar',
        text: 'Tepalik bag‘riga qurilgan tosh uylar. Ichida harorat tabiiy saqlanadi.',
        photos: ['Tosh uylar', 'Tosh uy yotoqxonasi', 'Dumaloq derazali burchak'],
      },
    },
  },
  ru: {
    title: 'Курорт в\u00a0горах Шахрисабза',
    lead: '1 500 метров над уровнем моря, 500 гектаров садов.',
    hint: 'Потяните, чтобы осмотреть отель',
    loading: '3D-вид загружается',
    noScene: 'Этот браузер не показывает 3D. Посмотрите места на фотографиях.',
    scene: '3D-вид отеля Miraki Gardens. Чтобы повернуть, проведите по экрану или нажимайте стрелки.',
    placesLabel: 'Места отеля',
    viewpointsLabel: 'Виды',
    viewpoints: ['У подножия гор', 'Вся территория', 'Отель', 'Со стороны бассейна', 'Сверху'],
    season: 'Время года',
    summer: 'Лето',
    winter: 'Зима',
    overview: 'Общий вид',
    photosLabel: 'Фотографии',
    enlarge: 'увеличить',
    close: 'Закрыть',
    places: {
      restaurant: {
        name: 'Ресторан',
        text: 'Ресторан на 120 мест. Из стеклянного зала и с открытой террасы видны горы.',
        photos: ['Терраса ресторана', 'Стеклянный зал', 'Зал на крыше'],
      },
      rooms: {
        name: 'Номера',
        text: 'Светлые номера и балконы с видом на горы.',
        photos: [
          'Номер «Стандарт»',
          'Номер «Стандарт», с другой стороны',
          'Спальня',
          'Спальня люкса',
          'Гостиная люкса',
          'Ванная',
        ],
        rooms: [
          { name: 'Стандарт', size: '30 м², 2 гостя' },
          { name: 'Люкс', size: '40 м², 2 гостя' },
        ],
      },
      pool: {
        name: 'Бассейн',
        text: 'Открытый бассейн с шезлонгами и видом на холмы.',
        photos: ['Бассейн сверху', 'Бассейн и здание отеля', 'Бассейн вечером'],
      },
      garden: {
        name: 'Сад',
        text: 'Пруд с мостиком, искусственная пещера и сады на склоне.',
        photos: ['Мостик и пруд', 'Сад на склоне', 'Цветущая пергола'],
      },
      president: {
        name: 'Президентский люкс',
        text: 'Отдельный номер под зелёным холмом: внутренний дворик с цветами, спальня и кинозал.',
        photos: ['Внутренний дворик с цветами', 'Спальня', 'Большая кровать', 'Кинозал'],
        rooms: [{ size: '55 м², 4 гостя' }],
      },
      cinema: {
        name: 'Летний кинотеатр',
        text: 'Большой экран под открытым небом, мягкие кресла и место для костра.',
        photos: ['Костёр и экран', 'Кинотеатр сверху'],
      },
      houses: {
        name: 'Каменные дома',
        text: 'Каменные дома, встроенные в холм. Внутри держится естественная температура.',
        photos: ['Каменные дома', 'Спальня каменного дома', 'Уголок с круглым окном'],
      },
    },
  },
  en: {
    title: 'A resort in the Shahrisabz mountains',
    lead: '1,500 metres up, among 500 hectares of gardens.',
    hint: 'Drag to look around the hotel',
    loading: 'Getting the 3D view ready',
    noScene: 'This browser can’t show the 3D view. See the places in photos.',
    scene: '3D view of the Miraki Gardens hotel. Drag or press the arrow keys to turn it.',
    placesLabel: 'Places at the hotel',
    viewpointsLabel: 'Viewpoints',
    viewpoints: ['At the foot of the mountains', 'The whole estate', 'The hotel', 'From the pool side', 'From above'],
    season: 'Season',
    summer: 'Summer',
    winter: 'Winter',
    overview: 'Overview',
    photosLabel: 'Photos',
    enlarge: 'enlarge',
    close: 'Close',
    places: {
      restaurant: {
        name: 'Restaurant',
        text: 'A 120-seat restaurant. The glass hall and open terrace both look out to the mountains.',
        photos: ['Restaurant terrace', 'Glass hall', 'Rooftop hall'],
      },
      rooms: {
        name: 'Rooms',
        text: 'Bright rooms and balconies with mountain views.',
        photos: [
          'Standard room',
          'Standard room from the other side',
          'Bedroom',
          'Suite bedroom',
          'Suite living room',
          'Bathroom',
        ],
        rooms: [
          { name: 'Standard', size: '30 m², 2 guests' },
          { name: 'Suite', size: '40 m², 2 guests' },
        ],
      },
      pool: {
        name: 'Pool',
        text: 'An open-air pool with sun loungers and a view of the hills.',
        photos: ['Pool from above', 'Pool and hotel building', 'Pool in the evening'],
      },
      garden: {
        name: 'Garden',
        text: 'A pond with a footbridge, a man-made cave and gardens on the slope.',
        photos: ['Footbridge and pond', 'Hillside garden', 'Flowering pergola'],
      },
      president: {
        name: 'President Suite',
        text: 'A separate suite under a green hill: a flowering inner courtyard, a bedroom and a cinema room.',
        photos: ['Flowering inner courtyard', 'Bedroom', 'Large bed', 'Cinema room'],
        rooms: [{ size: '55 m², 4 guests' }],
      },
      cinema: {
        name: 'Open-air cinema',
        text: 'A big screen under the open sky, soft seats and a fire pit.',
        photos: ['Fire pit and screen', 'Cinema from above'],
      },
      houses: {
        name: 'Stone houses',
        text: 'Stone houses built into the hillside, where the temperature stays naturally even.',
        photos: ['Stone houses', 'Stone house bedroom', 'Nook with a round window'],
      },
    },
  },
};
