'use client';

import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react';
import { StorefrontApi } from '@/lib/api';
import type { Cart } from '@/lib/types';

interface CartState {
  cart: Cart | null;
  loading: boolean;
  refresh: () => Promise<void>;
  addItem: (catalogItemId: string, variantId?: string | null, quantity?: number, options?: Record<string, any> | null) => Promise<Cart>;
  updateQuantity: (lineId: string, quantity: number) => Promise<Cart>;
  removeItem: (lineId: string) => Promise<Cart>;
  clear: () => Promise<Cart>;
}

const CartContext = createContext<CartState>({
  cart: null,
  loading: true,
  refresh: async () => {},
  addItem: async () => ({ id: null, items: [], count: 0, subtotal: 0 }),
  updateQuantity: async () => ({ id: null, items: [], count: 0, subtotal: 0 }),
  removeItem: async () => ({ id: null, items: [], count: 0, subtotal: 0 }),
  clear: async () => ({ id: null, items: [], count: 0, subtotal: 0 })
});

export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<Cart | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const c = await StorefrontApi.cart();
      setCart(c);
    } catch {
      setCart(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const addItem = useCallback(
    async (catalogItemId: string, variantId?: string | null, quantity?: number, options?: Record<string, any> | null) => {
      const c = await StorefrontApi.addToCart({ catalogItemId, variantId, quantity, options });
      setCart(c);
      return c;
    },
    []
  );

  const updateQuantity = useCallback(async (lineId: string, quantity: number) => {
    const c = await StorefrontApi.updateCartItem(lineId, quantity);
    setCart(c);
    return c;
  }, []);

  const removeItem = useCallback(async (lineId: string) => {
    const c = await StorefrontApi.removeCartItem(lineId);
    setCart(c);
    return c;
  }, []);

  const clear = useCallback(async () => {
    const c = await StorefrontApi.clearCart();
    setCart(c);
    return c;
  }, []);

  return (
    <CartContext.Provider value={{ cart, loading, refresh, addItem, updateQuantity, removeItem, clear }}>
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  return useContext(CartContext);
}
