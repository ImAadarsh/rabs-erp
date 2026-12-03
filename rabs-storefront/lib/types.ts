export interface Variant {
  id: string;
  variantSku: string;
  name: string | null;
  options: {
    option1: { name: string; value: string } | null;
    option2: { name: string; value: string } | null;
    option3: { name: string; value: string } | null;
  };
  price: number;
  compareAtPrice: number | null;
  imageUrl: string | null;
  images: string[];
  availableStock: number;
  inStock: boolean;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  slug: string;
  category: string | null;
  subCategory: string | null;
  brand: string | null;
  description: string | null;
  longDescription: string | null;
  attributes: Record<string, any> | null;
  currency: string;
  price: number;
  compareAtPrice: number | null;
  fromPrice: number;
  primaryImage: string | null;
  images: string[];
  dimensions: {
    length: number | null;
    width: number | null;
    height: number | null;
    unit: string | null;
    weight: number | null;
    weightUnit: string | null;
  };
  hasVariants: boolean;
  availableStock: number | null;
  inStock: boolean;
  variants?: Variant[];
}

export interface Category {
  category: string | null;
  subCategory: string | null;
  count: number;
}

export interface ProductListResponse {
  items: Product[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface CartLine {
  id: string;
  catalogItemId: string;
  variantId: string | null;
  name: string;
  variantName: string | null;
  sku: string;
  quantity: number;
  unitPrice: number;
  compareAtPrice: number | null;
  lineTotal: number;
  image: string | null;
  options: Record<string, any> | null;
  availableStock: number | null;
  inStock: boolean;
}

export interface Cart {
  id: string | null;
  items: CartLine[];
  count: number;
  subtotal: number;
}

export interface Address {
  id: string;
  addressType: 'shipping' | 'billing';
  firstName: string;
  lastName: string | null;
  company: string | null;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  stateProvince: string | null;
  postalCode: string;
  countryCode: string;
  phone: string | null;
  email: string | null;
  isDefault: boolean;
}

export interface OrderItem {
  catalogItemId: string;
  variantId: string | null;
  sku: string;
  name: string;
  variantName: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  options: Record<string, any> | null;
}

export interface Order {
  id: string;
  orderNumber: string;
  paymentMethod: 'stripe' | 'cod' | 'bank_transfer';
  paymentStatus: string;
  status: string;
  currency: string;
  subtotal: number;
  discountAmount: number;
  shippingAmount: number;
  taxAmount: number;
  total: number;
  items: OrderItem[];
  shippingAddress: Record<string, any>;
  billingAddress: Record<string, any> | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ShippingMethod {
  code: string;
  name: string;
  price: number;
  etaLabel: string | null;
  freeOverAmount: number | null;
}

export interface StoreSettings {
  store: {
    name: string;
    tagline: string;
    phone: string;
    email: string;
    address: string;
    logoUrl: string;
    currency: string;
    countryCode: string;
  };
  hero: {
    title: string;
    subtitle: string;
    imageUrl: string;
    ctaLabel: string;
  };
  tax: { vatRate: number };
  shipping: { methods: ShippingMethod[] };
  payment: {
    methods: string[];
    bankDetails: Record<string, any> | null;
    stripePublishableKey: string;
  };
  pages: {
    about: string;
    privacy: string;
    terms: string;
    returns: string;
  };
  social: {
    instagram: string;
    facebook: string;
  };
}

export interface StorefrontUser {
  id: string;
  email: string | null;
  phone: string | null;
  firstName: string;
  lastName: string | null;
  avatarUrl: string | null;
  marketingOptIn: boolean;
  createdAt: string;
}
