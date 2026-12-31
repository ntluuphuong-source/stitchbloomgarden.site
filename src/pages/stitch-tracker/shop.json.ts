// The pattern row on the start screen of Stitch Tracker (public/stitch-tracker) reads this file.
import { listings } from '../../data/listings';
import { etsyLink } from '../../site.config';

export const GET = () =>
  new Response(
    JSON.stringify(
      // its own campaign name, so Etsy Stats shows what the app brings in
      listings.map((l) => ({ name: l.name, image: l.image, url: etsyLink(l.url).replace('utm_campaign=website', 'utm_campaign=stitch-tracker') })),
    ),
    { headers: { 'Content-Type': 'application/json' } },
  );
