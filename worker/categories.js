// The single source of truth for gallery categories, in display order.
// Exposed publicly as GET /api/categories.

const NAMES = [
  'Tacoma',
  'Lake Quinault Lodge',
  'Olympic Peninsula Exploration',
  'Visiting Seattle',
  'Pike Place Market',
  'Bainbridge Island',
  'The Museum of Flight',
  'Hotel Sorrento',
  'Downtown Seattle',
];

export function slugify(name) {
  return name.toLowerCase().trim().replace(/\s+/g, '-');
}

export const CATEGORIES = Object.freeze(
  NAMES.map((name) => Object.freeze({ slug: slugify(name), name }))
);

export const CATEGORY_SLUGS = new Set(CATEGORIES.map((c) => c.slug));
