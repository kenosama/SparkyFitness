import { log } from '../../config/logging.js';

interface InternubelNutrient {
  code: string;
  name_fr: string;
  name_en: string;
  category: string;
  value: number | null;
  unit: string;
  qualifier: string | null;
  raw_value: string | null;
  basis_amount: number;
  basis_unit: string;
}

interface InternubelFoodSummary {
  id: number;
  source_id: number;
  name: string;
  display_name: string;
  brand: string | null;
  product_range: string | null;
  producer: string | null;
  source_url: string | null;
  basis_type: 'solid' | 'liquid';
}

interface InternubelSearchResponse {
  query: string;
  count: number;
  limit: number;
  offset: number;
  results: InternubelFoodSummary[];
}

interface InternubelFoodDetail extends InternubelFoodSummary {
  portions: Array<{
    label: string;
    value: number;
    unit: string;
    raw_value: string;
  }>;
  nutrients: InternubelNutrient[];
}

function normalizeBaseUrl(baseUrl?: string): string {
  if (!baseUrl?.trim()) {
    throw Object.assign(new Error('Internubel base URL is required.'), {
      status: 400,
    });
  }

  let normalized = baseUrl.trim();

  if (!normalized.startsWith('http://') && !normalized.startsWith('https://')) {
    normalized = `https://${normalized}`;
  }

  return normalized.endsWith('/') ? normalized.slice(0, -1) : normalized;
}

function buildHeaders(apiKey?: string): Record<string, string> {
  if (!apiKey?.trim()) {
    throw Object.assign(new Error('Internubel API key is required.'), {
      status: 400,
    });
  }

  return {
    Accept: 'application/json',
    'X-API-Key': apiKey.trim(),
    'User-Agent': 'SparkyFitness/Internubel',
  };
}

function round(value: number | null | undefined, digits = 4): number {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 0;
  }

  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function nutrientValue(nutrients: InternubelNutrient[], code: string): number {
  const nutrient = nutrients.find((item) => item.code === code);
  return round(nutrient?.value);
}

export function mapInternubelFood(food: InternubelFoodDetail) {
  const servingUnit = food.basis_type === 'liquid' ? 'ml' : 'g';

  const providerNutrients: Record<string, number> = {};
  const providerNutrientUnits: Record<string, string> = {};

  for (const nutrient of food.nutrients ?? []) {
    if (nutrient.value === null || !Number.isFinite(nutrient.value)) {
      continue;
    }

    const label = nutrient.name_fr || nutrient.name_en || nutrient.code;

    providerNutrients[label] = nutrient.value;
    providerNutrientUnits[label] = nutrient.unit;
  }

  const defaultVariant = {
    serving_size: 100,
    serving_unit: servingUnit,

    calories: nutrientValue(food.nutrients, 'energy_kcal'),
    protein: nutrientValue(food.nutrients, 'protein'),
    carbs: nutrientValue(food.nutrients, 'carbohydrate'),
    fat: nutrientValue(food.nutrients, 'fat'),

    saturated_fat: nutrientValue(food.nutrients, 'saturated_fat'),
    polyunsaturated_fat: nutrientValue(food.nutrients, 'polyunsaturated_fat'),
    monounsaturated_fat: nutrientValue(food.nutrients, 'monounsaturated_fat'),
    trans_fat: nutrientValue(food.nutrients, 'trans_fat'),

    cholesterol: nutrientValue(food.nutrients, 'cholesterol'),
    sodium: nutrientValue(food.nutrients, 'sodium'),
    potassium: nutrientValue(food.nutrients, 'potassium'),
    dietary_fiber: nutrientValue(food.nutrients, 'fiber'),
    sugars: nutrientValue(food.nutrients, 'sugars'),

    vitamin_a: nutrientValue(food.nutrients, 'vitamin_a'),
    vitamin_c: nutrientValue(food.nutrients, 'vitamin_c'),
    calcium: nutrientValue(food.nutrients, 'calcium'),
    iron: nutrientValue(food.nutrients, 'iron'),

    provider_nutrients: providerNutrients,
    provider_nutrient_units: providerNutrientUnits,
    is_default: true,
  };

  return {
    name: food.display_name || food.name,
    brand: food.brand || food.producer || null,
    provider_external_id: String(food.source_id),
    provider_type: 'internubel',
    is_custom: false,
    default_variant: defaultVariant,
    variants: [defaultVariant],
  };
}

export async function getInternubelFoodDetails(
  externalId: string,
  baseUrl?: string,
  apiKey?: string
) {
  const normalizedBaseUrl = normalizeBaseUrl(baseUrl);
  const url = `${normalizedBaseUrl}/foods/${encodeURIComponent(externalId)}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: buildHeaders(apiKey),
  });

  if (!response.ok) {
    throw Object.assign(
      new Error(`Internubel API returned status ${response.status}`),
      { status: response.status === 404 ? 404 : 502 }
    );
  }

  const food = (await response.json()) as InternubelFoodDetail;

  return mapInternubelFood(food);
}

export async function searchInternubelFoods(
  query: string,
  page = 1,
  pageSize = 20,
  baseUrl?: string,
  apiKey?: string
) {
  const normalizedBaseUrl = normalizeBaseUrl(baseUrl);
  const offset = (page - 1) * pageSize;

  const params = new URLSearchParams({
    q: query,
    limit: String(pageSize),
    offset: String(offset),
  });

  const url = `${normalizedBaseUrl}/foods/search?${params.toString()}`;

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: buildHeaders(apiKey),
    });

    if (!response.ok) {
      throw new Error(
        `Internubel search API returned status ${response.status}`
      );
    }

    const data = (await response.json()) as InternubelSearchResponse;
    const summaries = Array.isArray(data.results) ? data.results : [];

    /*
     * L’endpoint de recherche Internubel ne contient pas les nutriments.
     * On récupère donc les fiches détaillées en parallèle.
     */
    const foods = await Promise.all(
      summaries.map((item) =>
        getInternubelFoodDetails(
          String(item.source_id),
          normalizedBaseUrl,
          apiKey
        )
      )
    );

    return {
      foods,
      pagination: {
        page,
        pageSize,
        totalCount:
          summaries.length < pageSize
            ? offset + summaries.length
            : offset + pageSize + 1,
        hasMore: summaries.length === pageSize,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    log('error', `Internubel search failed: ${message}`);
    throw error;
  }
}

export default {
  searchInternubelFoods,
  getInternubelFoodDetails,
  mapInternubelFood,
};
