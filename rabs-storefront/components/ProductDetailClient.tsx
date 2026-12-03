'use client';

import { useMemo, useState } from 'react';
import { Minus, Plus, ShoppingBag, Check } from 'lucide-react';
import { useCart } from './cart-context';
import { formatPrice, formatDimensions } from '@/lib/format';
import type { Product, Variant } from '@/lib/types';

interface OptionDim {
  name: string;
  values: string[];
}

function optionDims(product: Product): OptionDim[] {
  const dims: OptionDim[] = [];
  const collect = (idx: 1 | 2 | 3) => {
    const name = product.variants?.map((v) => v.options[`option${idx}` as 'option1']?.name).find(Boolean) || null;
    if (!name) return;
    const values = Array.from(new Set(product.variants!.map((v) => v.options[`option${idx}` as 'option1']?.value).filter((v): v is string => !!v)));
    if (values.length) dims.push({ name, values });
  };
  collect(1);
  collect(2);
  collect(3);
  return dims;
}

export default function ProductDetailClient({ product }: { product: Product }) {
  const { addItem } = useCart();
  const dims = useMemo(() => optionDims(product), [product]);

  const initialSelected = useMemo(() => {
    const v = product.variants?.find((x) => x.inStock) || product.variants?.[0];
    const out: Record<string, string> = {};
    if (!v) return out;
    for (const d of dims) {
      const opt = [v.options.option1, v.options.option2, v.options.option3].find((o) => o?.name === d.name);
      if (opt?.value) out[d.name] = opt.value;
    }
    return out;
  }, [product, dims]);

  const [selected, setSelected] = useState<Record<string, string>>(initialSelected);
  const [quantity, setQuantity] = useState(1);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);
  const [activeImage, setActiveImage] = useState<string | null>(null);

  const selectedVariant: Variant | undefined = useMemo(() => {
    if (!product.hasVariants) return undefined;
    return product.variants?.find((v) =>
      dims.every((d) => {
        const val = selected[d.name];
        if (!val) return true;
        const opt = [v.options.option1, v.options.option2, v.options.option3].find((o) => o?.name === d.name);
        return opt?.value === val;
      })
    );
  }, [product, dims, selected]);

  const price = selectedVariant ? selectedVariant.price : product.hasVariants ? product.fromPrice : product.price;
  const compareAt = selectedVariant?.compareAtPrice ?? product.compareAtPrice;
  const image = activeImage || selectedVariant?.imageUrl || product.primaryImage || product.images[0] || null;
  const images = Array.from(new Set([
    ...(product.images || []),
    ...(selectedVariant?.images || []),
    ...(selectedVariant?.imageUrl ? [selectedVariant.imageUrl] : []),
    ...(product.variants?.map((v) => v.imageUrl).filter((u): u is string => !!u) || [])
  ]));

  const inStock = selectedVariant ? selectedVariant.inStock : product.inStock;
  const needsSelection = product.hasVariants && !selectedVariant && dims.length > 0;

  const attrs = product.attributes || {};
  const features = Array.isArray(attrs.features) ? (attrs.features as string[]) : [];
  const dimensions = (attrs.dimensions as { friendly?: string; details?: { label: string; value: string }[] } | null) || null;
  const specifications = Array.isArray(attrs.specifications) ? (attrs.specifications as { label: string; value: string }[]) : [];
  const care = typeof attrs.care === 'string' ? attrs.care : null;
  const warranty = typeof attrs.warranty === 'string' ? attrs.warranty : null;
  const assemblyRequired = typeof attrs.assemblyRequired === 'string' ? attrs.assemblyRequired : null;

  const extraAttributes = Object.entries(attrs).filter(
    ([k, v]) => !['productType', 'room', 'material', 'color', 'features', 'dimensions', 'specifications', 'care', 'warranty', 'assemblyRequired'].includes(k) && v !== null && v !== '' && typeof v !== 'object'
  );

  const savePercent = compareAt && compareAt > price ? Math.round(((compareAt - price) / compareAt) * 100) : 0;

  async function handleAdd() {
    if (needsSelection) {
      alert('Please choose your options.');
      return;
    }
    setAdding(true);
    try {
      await addItem(product.id, selectedVariant?.id || null, quantity, null);
      setAdded(true);
      setTimeout(() => setAdded(false), 1600);
    } catch (e: any) {
      alert(e?.message || 'Could not add to cart');
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="bg-neutral-50 min-h-screen">
      <div className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 lg:px-12">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-2">
          {/* Gallery */}
          <div>
            <div className="hover-zoom relative aspect-square overflow-hidden rounded-lg bg-neutral-100">
              {image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={image} alt={product.name} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-neutral-300">No image</div>
              )}
            </div>
            {images.length > 1 && (
              <div className="mt-4 flex gap-3 overflow-x-auto pb-2">
                {images.map((src, i) => (
                  <button key={i} onClick={() => setActiveImage(src)} className={`h-20 w-20 shrink-0 overflow-hidden rounded-lg border-2 ${image === src ? 'border-neutral-900' : 'border-transparent'}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt="" className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Details */}
          <div>
            <p className="micro-label">{product.category}{product.subCategory ? ` · ${product.subCategory}` : ''}</p>
            <h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight text-neutral-900 sm:text-4xl">{product.name}</h1>
            {product.sku && <p className="mt-1 text-xs text-neutral-400">Item: {product.sku}</p>}

            <div className="mt-4 flex items-baseline gap-3">
              <span className="text-2xl font-semibold text-neutral-900">{formatPrice(price, product.currency)}</span>
              {compareAt && compareAt > price && (
                <>
                  <span className="text-lg text-neutral-400 line-through">{formatPrice(compareAt, product.currency)}</span>
                  {savePercent > 0 && <span className="rounded bg-[#a31f24] px-2 py-0.5 text-xs font-semibold text-white">Save {savePercent}%</span>}
                </>
              )}
            </div>
            <p className="mt-1 text-xs text-neutral-500">VAT included · {inStock ? 'In stock' : 'Out of stock'}</p>

            {product.description && <p className="mt-6 text-neutral-600 leading-relaxed">{product.description}</p>}

            {/* Variant selectors */}
            {dims.map((dim) => (
              <div key={dim.name} className="mt-6">
                <p className="text-xs font-semibold uppercase tracking-widest text-neutral-500">{dim.name}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {dim.values.map((val) => (
                    <button
                      key={val}
                      onClick={() => setSelected((s) => ({ ...s, [dim.name]: s[dim.name] === val ? '' : val }))}
                      className={`rounded-full border px-4 py-2 text-sm transition-colors ${
                        selected[dim.name] === val ? 'border-neutral-900 bg-neutral-900 text-white' : 'border-neutral-300 text-neutral-700 hover:border-neutral-900'
                      }`}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              </div>
            ))}

            {/* Quantity + add */}
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <div className="flex items-center rounded-full border border-neutral-300 bg-white">
                <button onClick={() => setQuantity((q) => Math.max(1, q - 1))} className="p-3 text-neutral-600 hover:text-neutral-900" aria-label="Decrease"><Minus size={16} /></button>
                <span className="w-8 text-center text-sm font-semibold">{quantity}</span>
                <button onClick={() => setQuantity((q) => Math.min(99, q + 1))} className="p-3 text-neutral-600 hover:text-neutral-900" aria-label="Increase"><Plus size={16} /></button>
              </div>
              <button onClick={handleAdd} disabled={adding || !inStock} className="btn-brand flex-1 sm:flex-none sm:px-10">
                {added ? <><Check size={16} /> Added</> : <><ShoppingBag size={16} /> {needsSelection ? 'Choose options' : 'Add to cart'}</>}
              </button>
            </div>

            {/* Quick facts */}
            <div className="mt-8 grid grid-cols-3 gap-3 border-t border-neutral-200 pt-6">
              {[
                { icon: '🚚', label: 'Delivery' },
                { icon: '🔧', label: assemblyRequired || 'Assembly' },
                { icon: '🛡️', label: warranty || 'Warranty' }
              ].map((f) => (
                <div key={f.label} className="rounded-lg border border-neutral-200 bg-white p-3 text-center">
                  <div className="text-lg">{f.icon}</div>
                  <p className="mt-1 text-[11px] leading-snug text-neutral-600">{f.label}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Feature bullets */}
        {features.length > 0 && (
          <section className="mt-14 border-t border-neutral-200 pt-10">
            <h2 className="font-serif text-2xl font-semibold text-neutral-900">Product Details</h2>
            <ul className="mt-5 grid grid-cols-1 gap-x-8 gap-y-2.5 sm:grid-cols-2">
              {features.map((f, i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-neutral-700">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#a31f24]" />
                  {f}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Dimensions + Specifications */}
        {(dimensions || specifications.length > 0) && (
          <section className="mt-12 grid grid-cols-1 gap-8 lg:grid-cols-2">
            {dimensions && (
              <div className="rounded-lg border border-neutral-200 bg-white p-6">
                <h2 className="font-serif text-xl font-semibold text-neutral-900">Dimensions</h2>
                {dimensions.friendly && (
                  <p className="mt-2 text-sm font-semibold text-neutral-900">{dimensions.friendly}</p>
                )}
                {dimensions.details && dimensions.details.length > 0 && (
                  <dl className="mt-4 divide-y divide-neutral-100">
                    {dimensions.details.map((d, i) => (
                      <div key={i} className="flex justify-between py-2 text-sm">
                        <dt className="text-neutral-500">{d.label}</dt>
                        <dd className="font-medium text-neutral-900">{d.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            )}

            {specifications.length > 0 && (
              <div className="rounded-lg border border-neutral-200 bg-white p-6">
                <h2 className="font-serif text-xl font-semibold text-neutral-900">Specifications</h2>
                <dl className="mt-4 divide-y divide-neutral-100">
                  {specifications.map((s, i) => (
                    <div key={i} className="flex justify-between py-2 text-sm">
                      <dt className="capitalize text-neutral-500">{s.label}</dt>
                      <dd className="text-right font-medium text-neutral-900">{s.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </section>
        )}

        {/* Care / warranty / assembly */}
        {(care || warranty || assemblyRequired || extraAttributes.length > 0) && (
          <section className="mt-12 grid grid-cols-1 gap-8 lg:grid-cols-2">
            {care && (
              <div className="rounded-lg border border-neutral-200 bg-white p-6">
                <h2 className="font-serif text-xl font-semibold text-neutral-900">Care &amp; Cleaning</h2>
                <p className="mt-3 text-sm leading-relaxed text-neutral-600">{care}</p>
              </div>
            )}
            {(warranty || assemblyRequired) && (
              <div className="rounded-lg border border-neutral-200 bg-white p-6">
                <h2 className="font-serif text-xl font-semibold text-neutral-900">Warranty &amp; Assembly</h2>
                <dl className="mt-3 space-y-2 text-sm">
                  {warranty && (
                    <div className="flex justify-between">
                      <dt className="text-neutral-500">Warranty</dt>
                      <dd className="font-medium text-neutral-900">{warranty}</dd>
                    </div>
                  )}
                  {assemblyRequired && (
                    <div className="flex justify-between">
                      <dt className="text-neutral-500">Assembly</dt>
                      <dd className="font-medium text-neutral-900">{assemblyRequired}</dd>
                    </div>
                  )}
                </dl>
              </div>
            )}
          </section>
        )}

        {/* Legacy fallback: raw attributes / numeric dimensions */}
        {(extraAttributes.length > 0 || formatDimensions(product.dimensions)) && (
          <section className="mt-12">
            <div className="rounded-lg border border-neutral-200 bg-white p-6">
              <h2 className="font-serif text-xl font-semibold text-neutral-900">More details</h2>
              {formatDimensions(product.dimensions) && (
                <p className="mt-3 text-sm text-neutral-600">Overall dimensions: {formatDimensions(product.dimensions)}</p>
              )}
              {extraAttributes.length > 0 && (
                <dl className="mt-4 grid grid-cols-2 gap-4">
                  {extraAttributes.map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-xs uppercase tracking-widest text-neutral-400">{k.replace(/_/g, ' ')}</dt>
                      <dd className="mt-1 text-sm text-neutral-700">{String(v)}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          </section>
        )}

        {/* Long description */}
        {product.longDescription && product.longDescription !== product.description && (
          <div className="mx-auto mt-14 max-w-3xl">
            <h2 className="font-serif text-2xl font-semibold text-neutral-900">Details</h2>
            <div className="mt-4 whitespace-pre-line text-neutral-600" dangerouslySetInnerHTML={{ __html: product.longDescription }} />
          </div>
        )}
      </div>
    </div>
  );
}
