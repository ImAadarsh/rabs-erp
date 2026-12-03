/**
 * Import dummy furniture products (images in repo-root /dummy-products) into the
 * storefront catalog: catalog_items + variants + product_media + stock, with rich
 * Ashley-style detail (features, dimensions, specifications, care, warranty).
 *
 * Run: npm run import:products            (idempotent — skips SKUs that exist)
 *      npm run import:products -- --force (replace the seeded SKUs in place)
 *      PUBLIC_API_URL=https://api.rabsinteriors.app npm run import:products
 *
 * Media URLs are built from PUBLIC_API_URL, so when seeding a remote API set it
 * to that API's public origin and copy the images into its uploads directory:
 *   /dummy-products/*  ->  <API>/uploads/storefront/products/
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { In } from 'typeorm';
import { AppDataSource } from '../config/data-source.js';
import { env } from '../config/env.js';
import { CatalogItem } from '../entities/catalog/CatalogItem.js';
import { Variant } from '../entities/catalog/Variant.js';
import { ProductMedia } from '../entities/catalog/ProductMedia.js';
import { StockItem } from '../entities/inventory/StockItem.js';
import { Warehouse } from '../entities/inventory/Warehouse.js';
import { Location } from '../entities/iam/Location.js';
import { BusinessUnit } from '../entities/iam/BusinessUnit.js';
import { Organization } from '../entities/iam/Organization.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SOURCE_DIR = process.env.DUMMY_PRODUCTS_DIR || path.resolve(__dirname, '../../../dummy-products');
const TARGET_DIR = path.resolve(process.cwd(), env.UPLOADS_DIR, 'storefront', 'products');
const FORCE = process.argv.includes('--force');

interface SeedVariant {
  label: string;
  price: number;
  compareAt?: number;
  stock: number;
}

interface SeedProduct {
  sku: string;
  name: string;
  category: string;
  subCategory: string;
  brand: string;
  price: number;
  compareAt: number;
  stock: number;
  description: string;
  features: string[];
  friendlyDimensions: string;
  dimensionDetails: { label: string; value: string }[];
  specifications: { label: string; value: string }[];
  care?: string;
  warranty?: string;
  assemblyRequired?: string;
  material?: string;
  color?: string;
  /** Optional option name — when present, variants render as selectable pills. */
  optionName?: string;
  /** Optional variant list; falls back to one unnamed variant using price/stock. */
  variants?: SeedVariant[];
  images: string[];
}

const PRODUCTS: SeedProduct[] = [
  {
    sku: '9620538',
    name: 'Monaghan Sofa',
    category: 'Living Room',
    subCategory: 'Sofas',
    brand: 'RABS',
    price: 1299,
    compareAt: 2099,
    stock: 6,
    description:
      'The Monaghan sofa strikes a beautiful balance between classic and current. Traditional t-cushion seating and setback roll arms, angled for modern flair. A posh collection of pillows in spa mist and jacquard paisley make a muted, mellow complement to the casual textured chenille upholstery.',
    features: [
      'Plush, high-resiliency foam cushions wrapped in poly fibre',
      'Corner-blocked hardwood frame for lasting durability',
      'Reversible seat and back cushions for even wear',
      'Platform foundation resists sagging 3x better than spring systems',
      'Five coordinating toss pillows included',
      'Textured chenille upholstery with exposed feet in a faux-wood finish'
    ],
    friendlyDimensions: '98"W × 45"D × 39"H',
    dimensionDetails: [
      { label: 'Arm height', value: '26"' },
      { label: 'Distance between arms', value: '77"' },
      { label: 'Leg height', value: '3"' },
      { label: 'Minimum doorway width for delivery', value: '32"' },
      { label: 'Seat depth', value: '28"' },
      { label: 'Seat height', value: '21"' },
      { label: 'Top of cushion to top of back', value: '18"' }
    ],
    specifications: [
      { label: 'Fabric', value: 'Textured chenille' },
      { label: 'General colour', value: 'Ivory' },
      { label: 'Lifestyle', value: 'Vintage Casual' },
      { label: 'Material', value: 'Fabric' },
      { label: 'Pattern', value: 'Tweed' },
      { label: 'Seat count', value: '3' },
      { label: 'Upholstery feature', value: 'Reversible cushions, stationary' }
    ],
    care: 'Spot clean with upholstery shampoo or a mild dry-cleaning solvent. Do not saturate with liquid.',
    warranty: '5-year limited frame and spring warranty',
    assemblyRequired: 'Light assembly — legs and back only',
    material: 'Fabric',
    color: 'Ivory',
    images: ['96205-38-SET-10X8-CROP.webp', '96205-38-ANGLE-SW-P1-KO.webp', '96205-38-23-T776.webp']
  },
  {
    sku: '2430438',
    name: 'SimpleJoy Sofa',
    category: 'Living Room',
    subCategory: 'Sofas',
    brand: 'RABS',
    price: 1099,
    compareAt: 1799,
    stock: 8,
    description:
      'Lift the everyday with the SimpleJoy sofa. Upholstered in a warm rust textured weave, it pairs clean track arms and a low-profile silhouette with deep, supportive cushions — the spot everyone gravitates to. Two embroidered geometric accent pillows bring a shot of colour.',
    features: [
      'Deep, sink-in seat cushions in high-resiliency foam',
      'Corner-blocked frame with a smooth platform foundation',
      'Reversible cushions for easy upkeep',
      'Warm rust textured-weave upholstery',
      'Two embroidered geometric accent pillows included',
      'Low-profile silhouette with tailored track arms'
    ],
    friendlyDimensions: '72"W × 38"D × 36"H',
    dimensionDetails: [
      { label: 'Arm height', value: '24"' },
      { label: 'Seat depth', value: '24"' },
      { label: 'Seat height', value: '20"' },
      { label: 'Minimum doorway width for delivery', value: '30"' },
      { label: 'Seat count', value: '2' }
    ],
    specifications: [
      { label: 'Fabric', value: 'Textured woven' },
      { label: 'General colour', value: 'Rust orange' },
      { label: 'Material', value: 'Fabric' },
      { label: 'Pattern', value: 'Solid' },
      { label: 'Seat count', value: '2' },
      { label: 'Upholstery feature', value: 'Reversible cushions, stationary' }
    ],
    care: 'Vacuum regularly. Spot clean with a water-based upholstery shampoo.',
    warranty: '5-year limited frame warranty',
    assemblyRequired: 'No assembly required',
    material: 'Fabric',
    color: 'Rust orange',
    images: ['24304-38.webp', '24304-38-ANGLE-SW-P1-KO.webp', '24304-PILLOW-SWATCH.webp']
  },
  {
    sku: '9414038',
    name: 'Ashworth Sofa',
    category: 'Living Room',
    subCategory: 'Sofas',
    brand: 'RABS',
    price: 999,
    compareAt: 1499,
    stock: 5,
    description:
      'The Ashworth sofa brings relaxed, tailored comfort to the living room. A softly textured ivory weave, low track arms and deep seats keep it easy to live with, while four blue-and-ivory toss pillows add a crisp coastal accent.',
    features: [
      'Tailored low track arms with a clean silhouette',
      'High-resiliency foam cushions with fibre wrap',
      'Corner-blocked frame with sinuous spring support',
      'Textured ivory upholstery',
      'Four coordinating accent pillows included',
      'Low-profile feet in a dark wood finish'
    ],
    friendlyDimensions: '88"W × 40"D × 37"H',
    dimensionDetails: [
      { label: 'Arm height', value: '25"' },
      { label: 'Seat depth', value: '22"' },
      { label: 'Seat height', value: '20"' },
      { label: 'Leg height', value: '2"' },
      { label: 'Seat count', value: '3' }
    ],
    specifications: [
      { label: 'Fabric', value: 'Textured weave' },
      { label: 'General colour', value: 'Ivory' },
      { label: 'Material', value: 'Fabric' },
      { label: 'Pattern', value: 'Solid' },
      { label: 'Seat count', value: '3' },
      { label: 'Upholstery feature', value: 'Stationary' }
    ],
    care: 'Spot clean with a mild solvent. Avoid direct sunlight to prevent fading.',
    warranty: '5-year limited frame warranty',
    assemblyRequired: 'Light assembly — feet only',
    material: 'Fabric',
    color: 'Ivory',
    images: ['94140-38-HEAD-ON-SW.webp', '94140-38-T711-6.webp']
  },
  {
    sku: 'LTH-611',
    name: 'Harbor Leather Loveseat',
    category: 'Living Room',
    subCategory: 'Sofas',
    brand: 'RABS',
    price: 1399,
    compareAt: 1999,
    stock: 4,
    description:
      'Traditional craftsmanship with an inviting, lived-in feel. The Harbor loveseat is wrapped in a rich walnut-brown leather with deep rolled arms, nailhead trim and carved wood accents. Two fringed chenille pillows complete the look.',
    features: [
      'Rich walnut-brown leather upholstery',
      'Deep rolled arms with nailhead trim',
      'Carved wood base rail and bun feet',
      'High-resiliency foam seat cushions',
      'Two fringed accent pillows included',
      'Corner-blocked frame for lasting strength'
    ],
    friendlyDimensions: '68"W × 40"D × 40"H',
    dimensionDetails: [
      { label: 'Arm height', value: '27"' },
      { label: 'Seat depth', value: '24"' },
      { label: 'Seat height', value: '21"' },
      { label: 'Leg height', value: '3"' },
      { label: 'Seat count', value: '2' }
    ],
    specifications: [
      { label: 'Upholstery', value: 'Leather' },
      { label: 'General colour', value: 'Walnut brown' },
      { label: 'Material', value: 'Leather + wood' },
      { label: 'Pattern', value: 'Solid' },
      { label: 'Seat count', value: '2' },
      { label: 'Upholstery feature', value: 'Stationary, nailhead trim' }
    ],
    care: 'Dust leather regularly with a soft cloth. Clean with a leather cleaner only; avoid harsh solvents and direct sunlight.',
    warranty: '5-year limited frame warranty; 2-year leather warranty',
    assemblyRequired: 'Light assembly — feet only',
    material: 'Leather',
    color: 'Walnut brown',
    images: ['61mQcBk0ljL._AC_SL1000.webp', '61r9pRVvaJL._AC_SL1000.webp']
  },
  {
    sku: 'B63392',
    name: 'Bostwick 3-Drawer Nightstand',
    category: 'Bedroom',
    subCategory: 'Nightstands',
    brand: 'RABS',
    price: 449,
    compareAt: 649,
    stock: 9,
    description:
      'Generous bedside storage with a warm, rustic feel. The Bostwick nightstand pairs a dark two-tone wood finish with three deep drawers and long black bar pulls — plenty of room for books, chargers and the things you reach for at night.',
    features: [
      'Three deep drawers with smooth metal runners',
      'Long black bar pulls',
      'Solid and engineered wood construction',
      'Dark two-tone rustic finish',
      'Felt-lined top drawer',
      'Sturdy square legs with levellers'
    ],
    friendlyDimensions: '28"W × 18"D × 30"H',
    dimensionDetails: [
      { label: 'Drawer count', value: '3' },
      { label: 'Top drawer interior', value: '22"W × 14"D × 5"H' },
      { label: 'Lower drawer interior', value: '22"W × 14"D × 6"H' },
      { label: 'Leg height', value: '4"' },
      { label: 'Weight capacity (top)', value: '30 kg' }
    ],
    specifications: [
      { label: 'Material', value: 'Engineered wood + solid wood' },
      { label: 'Finish', value: 'Dark two-tone rustic' },
      { label: 'Hardware', value: 'Black bar pulls' },
      { label: 'Drawers', value: '3' },
      { label: 'Assembly', value: 'Required' }
    ],
    care: 'Wipe clean with a soft, dry cloth. Avoid abrasive cleaners and direct sunlight.',
    warranty: '1-year limited warranty',
    assemblyRequired: 'Required (legs and handles)',
    material: 'Wood',
    color: 'Dark brown',
    images: ['B633-92-10x8-CROP.webp']
  },
  {
    sku: 'D73135',
    name: 'Burkhaus Extension Dining Table',
    category: 'Dining Room',
    subCategory: 'Dining Tables',
    brand: 'RABS',
    price: 899,
    compareAt: 1399,
    stock: 7,
    description:
      'Host with ease. The Burkhaus dining table seats six comfortably and extends with a self-storing leaf when extra guests arrive. A charcoal-grey finish over a sturdy, square-leg base makes it a centrepiece that suits both modern and rustic rooms.',
    features: [
      'Seats 6, extends to seat 8 with self-storing leaf',
      'Charcoal-grey wood finish',
      'Sturdy square-leg base with levellers',
      'Seats up to 8 when extended',
      'Finger-joint joinery for lasting strength',
      'Chairs sold separately'
    ],
    friendlyDimensions: '72"W × 40"D × 30"H (extends to 90"W)',
    dimensionDetails: [
      { label: 'Tabletop thickness', value: '1.5"' },
      { label: 'Leg height', value: '28.5"' },
      { label: 'Clearance under table', value: '26"' },
      { label: 'Seats', value: '6 (8 extended)' },
      { label: 'Leaf', value: 'Self-storing, 18"' }
    ],
    specifications: [
      { label: 'Material', value: 'Veneer + solid wood' },
      { label: 'Finish', value: 'Charcoal grey' },
      { label: 'Shape', value: 'Rectangular' },
      { label: 'Extendable', value: 'Yes — self-storing leaf' }
    ],
    care: 'Wipe with a damp cloth and dry immediately. Use placemats and coasters.',
    warranty: '1-year limited warranty',
    assemblyRequired: 'Required',
    material: 'Wood',
    color: 'Charcoal grey',
    optionName: 'Set',
    variants: [
      { label: 'Table only', price: 899, compareAt: 1399, stock: 4 },
      { label: 'Table + 6 chairs', price: 1499, compareAt: 2199, stock: 3 }
    ],
    images: ['D731-35-4X3.webp', 'D731-35-ANGLE-LEAF-SW-P1-KO-4X3.webp']
  },
  {
    sku: 'H52701',
    name: 'Harborview Executive Office Chair',
    category: 'Home Office',
    subCategory: 'Office Chairs',
    brand: 'RABS',
    price: 399,
    compareAt: 599,
    stock: 12,
    description:
      'Work comfortably for longer. The Harborview executive chair pairs a traditional wood frame with padded leather upholstery, a high back and a five-star base on castors. Pneumatic height adjustment and a smooth swivel keep long days at the desk easy.',
    features: [
      'Padded leather seat and high back',
      'Traditional wood frame and open arms',
      'Pneumatic height adjustment',
      'Smooth 360° swivel',
      'Five-star wood base with castors',
      'Weight capacity 120 kg'
    ],
    friendlyDimensions: '26"W × 26"D × 40"H',
    dimensionDetails: [
      { label: 'Seat height range', value: '18"–21"' },
      { label: 'Seat depth', value: '19"' },
      { label: 'Back height', value: '22"' },
      { label: 'Arm height (from seat)', value: '8"' },
      { label: 'Weight capacity', value: '120 kg' }
    ],
    specifications: [
      { label: 'Upholstery', value: 'Bonded leather' },
      { label: 'Frame', value: 'Solid wood' },
      { label: 'Colour', value: 'Brown leather / espresso wood' },
      { label: 'Base', value: '5-star wood with castors' },
      { label: 'Adjustment', value: 'Pneumatic height, swivel' }
    ],
    care: 'Wipe the leather with a damp cloth and dry immediately. Check castors and tighten fixings periodically.',
    warranty: '2-year limited warranty',
    assemblyRequired: 'Required',
    material: 'Leather + wood',
    color: 'Brown',
    images: ['H527-01A-SD_BIG.webp']
  },
  {
    sku: 'M58231',
    name: 'M5 Memory Foam Mattress',
    category: 'Bedroom',
    subCategory: 'Mattresses',
    brand: 'RABS',
    price: 799,
    compareAt: 1199,
    stock: 10,
    description:
      'Sleep deeper. The M5 memory foam mattress contours to your body to relieve pressure points, with a breathable gel layer that keeps you cool through the night and a supportive base that keeps your spine aligned.',
    features: [
      '13" profile with gel-infused memory foam',
      'Pressure-relieving contouring support',
      'Breathable cover for cool, comfortable sleep',
      'Motion isolation — no partner disturbance',
      'Medium-firm comfort, suits all sleep positions',
      '10-year warranty'
    ],
    friendlyDimensions: '60"W × 80"L × 13"H (Double)',
    dimensionDetails: [
      { label: 'Thickness', value: '13"' },
      { label: 'Comfort level', value: 'Medium-firm' },
      { label: 'Foam layers', value: 'Gel memory foam + high-density base' },
      { label: 'Suitable for', value: 'All sleep positions' },
      { label: 'Available sizes', value: 'Single, Double, King, Super King' }
    ],
    specifications: [
      { label: 'Type', value: 'Memory foam' },
      { label: 'Comfort', value: 'Medium-firm' },
      { label: 'Cover', value: 'Removable, breathable knit' },
      { label: 'Motion isolation', value: 'Yes' },
      { label: 'Warranty', value: '10 years' }
    ],
    care: 'Rotate head-to-foot every 3 months. Use a mattress protector. Spot clean the cover.',
    warranty: '10-year warranty',
    assemblyRequired: 'No assembly — unroll and allow 24 hours to expand',
    material: 'Memory foam',
    color: 'White',
    optionName: 'Size',
    variants: [
      { label: 'Single', price: 599, compareAt: 899, stock: 3 },
      { label: 'Double', price: 799, compareAt: 1199, stock: 4 },
      { label: 'King', price: 949, compareAt: 1399, stock: 2 },
      { label: 'Super King', price: 1099, compareAt: 1599, stock: 1 }
    ],
    images: ['M58231W2_1_ef921af6-e01e-4f13-93b3-518a2dba42e3.webp']
  },
  {
    sku: 'LMP-201',
    name: 'Beckworth Scroll Table Lamp',
    category: 'Bedroom',
    subCategory: 'Lighting',
    brand: 'RABS',
    price: 89,
    compareAt: 129,
    stock: 18,
    description:
      'A warm glow for the bedside. The Beckworth table lamp pairs a linen drum shade with an ornate dark-metal scroll base for soft, diffused light that makes a bedroom feel calm and inviting.',
    features: [
      'Linen drum shade for warm, diffused light',
      'Ornate dark-metal scroll base',
      'Inline switch on the cord',
      'E27 fitting — LED bulb compatible',
      '1.8m fabric cord'
    ],
    friendlyDimensions: '12"W × 12"D × 27"H',
    dimensionDetails: [
      { label: 'Shade diameter', value: '12"' },
      { label: 'Height', value: '27"' },
      { label: 'Base diameter', value: '7"' },
      { label: 'Cord length', value: '1.8m' },
      { label: 'Bulb fitting', value: 'E27 (bulb not included)' }
    ],
    specifications: [
      { label: 'Material', value: 'Metal + linen' },
      { label: 'Colour', value: 'Aged bronze / cream' },
      { label: 'Switch', value: 'Inline' },
      { label: 'Bulb', value: 'E27, max 60W' }
    ],
    care: 'Dust with a soft, dry cloth. Unplug before cleaning.',
    warranty: '1-year limited warranty',
    assemblyRequired: 'No assembly required',
    material: 'Metal + linen',
    color: 'Aged bronze',
    images: ['lamp-scroll-table.webp']
  },
  {
    sku: 'LMP-301',
    name: 'Millbrook Tripod Table Lamp',
    category: 'Living Room',
    subCategory: 'Lighting',
    brand: 'RABS',
    price: 79,
    compareAt: 119,
    stock: 15,
    description:
      'Sculptural and simple. The Millbrook table lamp sets a dark wood tripod base under a natural linen drum shade — a quiet, contemporary accent for a console, side table or pair of bedside tables.',
    features: [
      'Dark wood tripod base',
      'Natural linen drum shade',
      'Inline switch on the cord',
      'E27 fitting — LED bulb compatible',
      '1.8m fabric cord'
    ],
    friendlyDimensions: '13"W × 13"D × 25"H',
    dimensionDetails: [
      { label: 'Shade diameter', value: '13"' },
      { label: 'Height', value: '25"' },
      { label: 'Base spread', value: '8"' },
      { label: 'Cord length', value: '1.8m' },
      { label: 'Bulb fitting', value: 'E27 (bulb not included)' }
    ],
    specifications: [
      { label: 'Material', value: 'Wood + linen' },
      { label: 'Colour', value: 'Espresso / natural linen' },
      { label: 'Switch', value: 'Inline' },
      { label: 'Bulb', value: 'E27, max 60W' }
    ],
    care: 'Dust with a soft, dry cloth. Unplug before cleaning.',
    warranty: '1-year limited warranty',
    assemblyRequired: 'Light assembly — screw base to shade',
    material: 'Wood + linen',
    color: 'Espresso',
    images: ['lamp-tripod-table.webp', '94140-38-T711-6.webp']
  }
];

async function ensureOrg(orgId: string): Promise<Organization> {
  const repo = AppDataSource.getRepository(Organization);
  let org = await repo.findOne({ where: { id: orgId as any } });
  if (org) return org;
  org = repo.create({ name: 'RABS Carpets & Furniture', legalName: 'RABS Interiors', status: 'active' });
  org = await repo.save(org);
  console.log('Created organization', org.id);
  return org;
}

async function ensureWarehouse(orgId: string): Promise<Warehouse> {
  const rows: any[] = await AppDataSource.query(
    `SELECT w.* FROM warehouses w
      JOIN locations l ON l.id = w.location_id
      JOIN business_units b ON b.id = l.business_unit_id
     WHERE b.organization_id = ? LIMIT 1`,
    [orgId]
  );
  if (rows.length) return rows[0];

  const bu = await AppDataSource.getRepository(BusinessUnit).save(
    AppDataSource.getRepository(BusinessUnit).create({
      organization: { id: orgId } as Organization,
      code: 'MAIN',
      name: 'Main Business',
      type: 'retail',
      status: 'active'
    })
  );
  const loc = await AppDataSource.getRepository(Location).save(
    AppDataSource.getRepository(Location).create({
      businessUnit: { id: bu.id } as BusinessUnit,
      code: 'MAIN',
      name: 'Main Showroom',
      type: 'store',
      addressLine1: '194 Waterloo Road',
      city: 'Stoke-on-Trent',
      postalCode: 'ST6 3HF',
      countryCode: 'GB',
      isDefault: true,
      status: 'active'
    })
  );
  const wh = await AppDataSource.getRepository(Warehouse).save(
    AppDataSource.getRepository(Warehouse).create({
      location: { id: loc.id } as Location,
      code: 'MAIN',
      name: 'Main Warehouse',
      type: 'store',
      countryCode: 'GB',
      isDefault: true,
      status: 'active'
    })
  );
  console.log('Created warehouse chain for org', orgId);
  return wh;
}

function mediaUrl(filename: string): string {
  return `${env.PUBLIC_API_URL.replace(/\/$/, '')}/uploads/storefront/products/${filename}`;
}

function copyImages(product: SeedProduct): string[] {
  fs.mkdirSync(TARGET_DIR, { recursive: true });
  return product.images.map((f) => {
    const src = path.join(SOURCE_DIR, f);
    const dst = path.join(TARGET_DIR, f);
    if (!fs.existsSync(src)) throw new Error(`Missing image ${src}`);
    fs.copyFileSync(src, dst);
    return mediaUrl(f);
  });
}

async function main() {
  await AppDataSource.initialize();
  const orgId = env.STOREFRONT_ORG_ID || '1';
  await ensureOrg(orgId);
  const warehouse = await ensureWarehouse(orgId);

  const itemRepo = AppDataSource.getRepository(CatalogItem);
  const variantRepo = AppDataSource.getRepository(Variant);
  const mediaRepo = AppDataSource.getRepository(ProductMedia);
  const stockRepo = AppDataSource.getRepository(StockItem);

  let created = 0;
  let updated = 0;
  let skipped = 0;

  async function purge(item: CatalogItem) {
    const variants = await variantRepo.find({ where: { catalogItem: { id: item.id } } });
    const variantIds = variants.map((v) => v.id);
    await mediaRepo.delete({ catalogItem: { id: item.id } as CatalogItem });
    if (variantIds.length) {
      await stockRepo.delete({ variant: { id: In(variantIds) } as any });
      await mediaRepo.delete({ variant: { id: In(variantIds) } as any });
      await variantRepo.delete({ id: In(variantIds) } as any);
    }
    await itemRepo.delete({ id: item.id });
  }

  for (const [index, p] of PRODUCTS.entries()) {
    const existing = await itemRepo.findOne({ where: { organization: { id: orgId }, sku: p.sku } });
    if (existing && !FORCE) {
      console.log(`SKIP (exists): ${p.sku} — ${p.name}`);
      skipped++;
      continue;
    }
    if (existing) await purge(existing);

    const urls = copyImages(p);

    const attributes = {
      productType: p.subCategory.toLowerCase().replace(/[^a-z]+/g, '_'),
      room: p.category,
      material: p.material ?? null,
      color: p.color ?? null,
      features: p.features,
      dimensions: { friendly: p.friendlyDimensions, details: p.dimensionDetails },
      specifications: p.specifications,
      care: p.care ?? null,
      warranty: p.warranty ?? null,
      assemblyRequired: p.assemblyRequired ?? null
    };

    const item = await itemRepo.save(
      itemRepo.create({
        organization: { id: orgId } as Organization,
        sku: p.sku,
        name: p.name,
        description: p.description,
        longDescription: p.description,
        category: p.category,
        subCategory: p.subCategory,
        brand: p.brand,
        uom: 'item',
        costPrice: Math.round(p.price * 0.55),
        sellingPrice: p.price,
        currency: 'GBP',
        attributes,
        status: 'active',
        storefrontVisible: true,
        storefrontPrice: p.price,
        storefrontCompareAtPrice: p.compareAt,
        storefrontSortOrder: index
      })
    );

    const variantPlan: SeedVariant[] = p.variants?.length
      ? p.variants
      : [{ label: p.name, price: p.price, compareAt: p.compareAt, stock: p.stock }];

    for (const [vi, vp] of variantPlan.entries()) {
      const variant = await variantRepo.save(
        variantRepo.create({
          catalogItem: { id: item.id } as CatalogItem,
          variantSku: `${p.sku}-${String(vi + 1).padStart(2, '0')}`,
          name: p.variants?.length ? `${p.name} — ${vp.label}` : p.name,
          ...(p.optionName ? { option1Name: p.optionName, option1Value: vp.label } : {}),
          costPrice: Math.round(vp.price * 0.55),
          costCurrency: 'GBP',
          position: vi,
          status: 'active',
          storefrontPrice: vp.price,
          storefrontCompareAtPrice: vp.compareAt ?? p.compareAt
        })
      );

      await stockRepo.save(
        stockRepo.create({
          variant: { id: variant.id } as Variant,
          warehouse: { id: warehouse.id } as Warehouse,
          quantityOnHand: vp.stock,
          quantityReserved: 0,
          costPrice: Math.round(vp.price * 0.55),
          status: 'available'
        })
      );
    }

    // Media (first image = primary). Attached at item level so the gallery works
    // for products with several variants.
    for (let i = 0; i < urls.length; i++) {
      await mediaRepo.save(
        mediaRepo.create({
          catalogItem: { id: item.id } as CatalogItem,
          type: 'image',
          url: urls[i],
          filename: p.images[i],
          position: i,
          isPrimary: i === 0
        })
      );
    }

    console.log(
      `${existing ? 'UPDATED' : 'OK'}: ${p.sku} — ${p.name} (${urls.length} images, ${variantPlan.length} variant(s))`
    );
    existing ? updated++ : created++;
  }

  await AppDataSource.destroy();
  console.log(`\nDone. Created ${created}, updated ${updated}, skipped ${skipped}.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
