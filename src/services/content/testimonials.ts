import type { Reference } from './types';

/** The testimonials the Referenciák page renders, derived from the (active) references. */
export function toTestimonials(references: readonly Reference[]) {
  return references.map((ref) => ({
    id: ref.id,
    logo: ref.title,
    who: ref.who,
    quotes: ref.quotes,
    listItems: ref.listItems,
  }));
}

export type Testimonial = ReturnType<typeof toTestimonials>[number];
