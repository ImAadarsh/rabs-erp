'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { Search, X, SlidersHorizontal, ChevronLeft, ChevronRight } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { StorefrontApi } from '@/lib/api';
import type { Product, Category } from '@/lib/types';
import ProductCard from './ProductCard';

const SORTS = [
  { value: 'featured', label: 'Curated for You' },
  { value: 'newest', label: 'Recently Added' },
  { value: 'price_asc', label: 'Price: Low to High' },
  { value: 'price_desc', label: 'Price: High to Low' },
  { value: 'name', label: 'Name' }
];

function getPaginationItems(current: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const items: Array<number | 'ellipsis'> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(totalPages - 1, current + 1);
  if (start > 2) items.push('ellipsis');
  for (let p = start; p <= end; p++) items.push(p);
  if (end < totalPages - 1) items.push('ellipsis');
  items.push(totalPages);
  return items;
}

export default function ProductsClient() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [products, setProducts] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState<Category[]>([]);
  const [showFilterPanel, setShowFilterPanel] = useState(false);

  const q = searchParams.get('q') || '';
  const category = searchParams.get('category') || '';
  const subCategory = searchParams.get('subCategory') || '';
  const sort = searchParams.get('sort') || 'featured';
  const page = Math.max(1, Number(searchParams.get('page') || 1));
  const minPrice = searchParams.get('minPrice') || '';
  const maxPrice = searchParams.get('maxPrice') || '';

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await StorefrontApi.products({ q, category, subCategory, sort, page, minPrice, maxPrice });
      setProducts(res.items);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } catch {
      setProducts([]);
    } finally {
      setLoading(false);
    }
  }, [q, category, subCategory, sort, page, minPrice, maxPrice]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  useEffect(() => {
    StorefrontApi.categories().then(setCategories).catch(() => setCategories([]));
  }, []);

  function setParam(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    if (key !== 'page') params.delete('page');
    router.push(`${pathname}?${params.toString()}`, { scroll: false });
  }

  function goToPage(p: number) {
    const params = new URLSearchParams(searchParams.toString());
    params.set('page', String(p));
    router.push(`${pathname}?${params.toString()}`, { scroll: false });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function clearFilters() {
    router.push(pathname);
    setShowFilterPanel(false);
  }

  const hasActiveFilters = !!q || !!category || !!subCategory || !!minPrice || !!maxPrice || sort !== 'featured';

  const distinctCategories = Array.from(new Map(categories.map((c) => [c.category, c])).values());
  const subCategories = category ? categories.filter((c) => c.category === category) : [];
  const rangeStart = total === 0 ? 0 : (page - 1) * 24 + 1;
  const rangeEnd = Math.min(page * 24, total);

  return (
    <div className="min-h-screen bg-neutral-50 selection:bg-neutral-900 selection:text-white">
      {/* Collection header */}
      <div className="border-b border-neutral-200 bg-white">
        <div className="px-6 py-6 md:px-12 md:py-8">
          <div className="max-w-[1400px] mx-auto flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h1 className="text-3xl md:text-4xl font-serif tracking-tight text-neutral-900">
                {category || 'The Collection'}
              </h1>
              <p className="text-neutral-500 font-light mt-1 text-sm tracking-wide">
                {loading ? 'Curating pieces…' : total === 0 ? 'No pieces in this view' : `Showing ${rangeStart}–${rangeEnd} of ${total} pieces`}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full md:w-auto">
              <div className="relative group flex-1 md:w-64">
                <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 text-neutral-400 w-4 h-4" />
                <input
                  type="text"
                  placeholder="Search collection…"
                  value={q}
                  onChange={(e) => setParam('q', e.target.value)}
                  className="w-full pl-10 pr-4 py-3 md:py-2 bg-neutral-100 rounded-full text-sm placeholder:text-neutral-400 focus:outline-none focus:ring-1 focus:ring-neutral-900 transition-all border border-transparent focus:bg-white"
                />
              </div>
              <button
                onClick={() => setShowFilterPanel(true)}
                className="flex justify-center items-center gap-2 px-6 py-3 md:py-2 bg-neutral-900 text-white rounded-full text-sm tracking-widest uppercase font-medium hover:bg-neutral-800 transition-colors shrink-0"
              >
                <SlidersHorizontal className="w-4 h-4" /> Filters
                {hasActiveFilters && <span className="w-2 h-2 rounded-full bg-white ml-2"></span>}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Grid */}
      <div className="max-w-[1400px] mx-auto px-6 md:px-12 py-12 min-h-screen">
        {loading && products.length === 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-6 gap-y-12 md:gap-x-8 md:gap-y-14">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="aspect-[3/4] animate-pulse rounded-lg bg-neutral-200/70" />
            ))}
          </div>
        ) : products.length === 0 ? (
          <div className="text-center py-32">
            <h3 className="text-2xl font-serif text-neutral-900 mb-2">No pieces found.</h3>
            <p className="text-neutral-500 font-light mb-8">Try adjusting your filters.</p>
            <button onClick={clearFilters} className="px-6 py-3 border border-neutral-900 text-sm tracking-widest uppercase font-medium hover:bg-neutral-900 hover:text-white transition-colors">
              Reset Collection View
            </button>
          </div>
        ) : (
          <>
            <div className={`relative ${loading ? 'opacity-50 pointer-events-none transition-opacity' : ''}`}>
              <motion.div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-6 gap-y-12 md:gap-x-8 md:gap-y-14">
                <AnimatePresence>
                  {products.map((product, index) => (
                    <motion.div
                      key={`p-${product.id}`}
                      initial={{ opacity: 0, y: 14 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 8 }}
                      transition={{ duration: 0.38, delay: Math.min(index * 0.035, 0.28), ease: 'easeOut' }}
                    >
                      <ProductCard product={product} />
                    </motion.div>
                  ))}
                </AnimatePresence>
              </motion.div>
            </div>

            {totalPages > 1 && (
              <nav aria-label="Pagination" className="mt-20 pt-10 border-t border-neutral-200 flex flex-col items-center gap-6">
                <p className="text-[11px] uppercase tracking-[0.25em] text-neutral-400 font-medium">
                  Page {page} of {totalPages}
                </p>
                <div className="flex items-center gap-2 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => goToPage(page - 1)}
                    disabled={page <= 1 || loading}
                    className="group flex h-11 w-11 items-center justify-center border border-neutral-300 text-neutral-700 transition-colors hover:border-neutral-900 hover:bg-neutral-900 hover:text-white disabled:pointer-events-none disabled:opacity-30"
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
                  </button>

                  <div className="flex items-center gap-1.5 sm:gap-2">
                    {getPaginationItems(page, totalPages).map((item, index) =>
                      item === 'ellipsis' ? (
                        <span key={`ellipsis-${index}`} className="px-1 text-neutral-400 text-sm tracking-widest" aria-hidden>…</span>
                      ) : (
                        <button
                          key={item}
                          type="button"
                          onClick={() => goToPage(item)}
                          disabled={loading}
                          aria-current={item === page ? 'page' : undefined}
                          className={`min-w-[2.75rem] h-11 px-3 text-sm tracking-widest transition-colors ${
                            item === page
                              ? 'bg-neutral-900 text-white border border-neutral-900'
                              : 'border border-neutral-200 text-neutral-600 hover:border-neutral-900 hover:text-neutral-900'
                          }`}
                        >
                          {String(item).padStart(2, '0')}
                        </button>
                      )
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => goToPage(page + 1)}
                    disabled={page >= totalPages || loading}
                    className="group flex h-11 w-11 items-center justify-center border border-neutral-300 text-neutral-700 transition-colors hover:border-neutral-900 hover:bg-neutral-900 hover:text-white disabled:pointer-events-none disabled:opacity-30"
                    aria-label="Next page"
                  >
                    <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                  </button>
                </div>
              </nav>
            )}
          </>
        )}
      </div>

      {/* Slide-out filter panel */}
      <AnimatePresence>
        {showFilterPanel && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowFilterPanel(false)}
              className="fixed inset-0 bg-neutral-900/40 backdrop-blur-sm z-50 cursor-pointer"
            />

            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', bounce: 0, duration: 0.5 }}
              className="fixed top-0 right-0 w-full md:w-[480px] h-full bg-white z-50 shadow-2xl flex flex-col"
            >
              <div className="flex items-center justify-between px-8 py-6 border-b border-neutral-100">
                <h2 className="text-2xl font-serif text-neutral-900 tracking-tight">Refine</h2>
                <button onClick={() => setShowFilterPanel(false)} className="p-2 hover:bg-neutral-100 rounded-full transition-colors text-neutral-500 hover:text-neutral-900" aria-label="Close filters">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-8 space-y-10">
                {/* Search */}
                <div className="space-y-4">
                  <label className="block text-xs uppercase tracking-widest text-neutral-500 font-medium">Search</label>
                  <div className="relative">
                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400 w-4 h-4" />
                    <input
                      type="text"
                      placeholder="Search collection…"
                      value={q}
                      onChange={(e) => setParam('q', e.target.value)}
                      className="w-full pl-10 pr-10 py-3 bg-neutral-100 rounded-full text-sm placeholder:text-neutral-400 focus:outline-none focus:ring-1 focus:ring-neutral-900 transition-all border border-transparent focus:bg-white"
                    />
                    {q && (
                      <button type="button" onClick={() => setParam('q', '')} className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-neutral-900" aria-label="Clear search">
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Sort */}
                <div className="space-y-4">
                  <label className="block text-xs uppercase tracking-widest text-neutral-500 font-medium">Sort Order</label>
                  <div className="flex flex-col gap-2">
                    {SORTS.map((o) => (
                      <button
                        key={o.value}
                        onClick={() => setParam('sort', o.value)}
                        className={`text-left px-4 py-3 border text-sm transition-colors ${sort === o.value ? 'border-neutral-900 bg-neutral-900 text-white' : 'border-neutral-200 text-neutral-600 hover:border-neutral-400'}`}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Categories */}
                <div className="space-y-4">
                  <label className="block text-xs uppercase tracking-widest text-neutral-500 font-medium">Room &amp; Category</label>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => { setParam('category', ''); setParam('subCategory', ''); }}
                      className={`px-4 py-2 text-sm border transition-colors ${category === '' ? 'border-neutral-900 bg-neutral-900 text-white' : 'border-neutral-200 text-neutral-600 hover:border-neutral-400'}`}
                    >
                      All
                    </button>
                    {distinctCategories.map((c) => (
                      <button
                        key={c.category}
                        onClick={() => { setParam('category', c.category || ''); setParam('subCategory', ''); }}
                        className={`px-4 py-2 text-sm border transition-colors ${category === c.category && !subCategory ? 'border-neutral-900 bg-neutral-900 text-white' : 'border-neutral-200 text-neutral-600 hover:border-neutral-400'}`}
                      >
                        {c.category}
                      </button>
                    ))}
                  </div>

                  {category && subCategories.length > 0 && (
                    <div className="pt-2">
                      <p className="text-[11px] uppercase tracking-widest text-neutral-400 mb-2">Sub-category</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => setParam('subCategory', '')}
                          className={`px-4 py-2 text-sm border transition-colors ${subCategory === '' ? 'border-neutral-900 bg-neutral-900 text-white' : 'border-neutral-200 text-neutral-600 hover:border-neutral-400'}`}
                        >
                          All
                        </button>
                        {subCategories.map((c) => (
                          <button
                            key={c.subCategory}
                            onClick={() => setParam('subCategory', c.subCategory || '')}
                            className={`px-4 py-2 text-sm border transition-colors ${subCategory === c.subCategory ? 'border-neutral-900 bg-neutral-900 text-white' : 'border-neutral-200 text-neutral-600 hover:border-neutral-400'}`}
                          >
                            {c.subCategory}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Price range */}
                <div className="space-y-4 pt-4 border-t border-neutral-100">
                  <label className="block text-xs uppercase tracking-widest text-neutral-500 font-medium">Price Range (£)</label>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-neutral-400 mb-1">Min</label>
                      <input
                        type="number"
                        min={0}
                        placeholder="0"
                        value={minPrice}
                        onChange={(e) => setParam('minPrice', e.target.value)}
                        className="w-full px-4 py-3 text-sm border border-neutral-200 bg-white focus:outline-none focus:border-neutral-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-neutral-400 mb-1">Max</label>
                      <input
                        type="number"
                        min={0}
                        placeholder="Any"
                        value={maxPrice}
                        onChange={(e) => setParam('maxPrice', e.target.value)}
                        className="w-full px-4 py-3 text-sm border border-neutral-200 bg-white focus:outline-none focus:border-neutral-900"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Footer actions */}
              <div className="p-6 border-t border-neutral-100 bg-neutral-50 flex gap-4">
                <button
                  onClick={clearFilters}
                  className="px-6 py-4 text-sm tracking-widest uppercase font-medium text-neutral-500 hover:text-neutral-900 transition-colors"
                >
                  Reset
                </button>
                <button
                  onClick={() => setShowFilterPanel(false)}
                  className="flex-1 bg-neutral-900 text-white py-4 text-sm tracking-widest uppercase font-medium hover:bg-neutral-800 transition-colors"
                >
                  Apply Filters
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
