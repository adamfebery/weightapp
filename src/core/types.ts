/** Every synced record carries these, so two copies can be merged safely. */
export interface Rec {
  id: string;
  updated: number;
  deleted?: boolean;
}

export type Basis = 'g' | 'ml';

export interface Nutrients {
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
}

export interface Food extends Rec {
  name: string;
  brand: string;
  barcode?: string;
  basis: Basis;
  /** Per 100 g or 100 ml. */
  per100: Nutrients;
  /** Pack size in g or ml. */
  packSize: number | null;
  /** A countable portion, such as a 19 g biscuit. */
  unit: { name: string; size: number } | null;
  /** Usual amount in g or ml. */
  portion: number;
  /** Pack price in pence. */
  price: number | null;
  prices: { date: string; price: number }[];
}

export interface Entry extends Rec {
  date: string;
  /** Local time HH:MM, or null when logged for another day. */
  at: string | null;
  foodId: string | null;
  name: string;
  amount: number | null;
  basis: Basis;
  kcal: number;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  /** Pence, or null when the price isn't known. */
  cost: number | null;
}

export interface Meal extends Rec {
  name: string;
  items: { foodId: string; amount: number }[];
}

/** id is the date. */
export interface WeighIn extends Rec {
  lb: number;
}

/** id is the date. */
export interface DayNote extends Rec {
  partial: boolean;
}

export interface Profile extends Rec {
  sex: 'male' | 'female';
  birthYear: number;
  heightIn: number;
  activity: number;
  goalLb: number | null;
  /** Target loss in lb a week. */
  rate: number;
  targetKcal: number;
}

/** id is the date. Written only by the import job. */
export interface FitnessDay extends Rec {
  steps: number | null;
  activeKcal: number | null;
  totalKcal: number | null;
  watchSteps: number | null;
  watchTotalKcal: number | null;
  weightLb: number | null;
  exercises: { type: string; minutes: number }[];
}

export interface Summary extends Rec {
  kind: 'day' | 'week';
  date: string;
  created: string;
  headline: string;
  body: string;
  suggestion: string;
  source: 'claude' | 'numbers';
}

export interface Dataset {
  profile: Profile | null;
  foods: Food[];
  entries: Entry[];
  weights: WeighIn[];
  days: DayNote[];
  fitness: FitnessDay[];
}
