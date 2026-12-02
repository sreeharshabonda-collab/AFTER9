import React, { useMemo, useState } from 'react';
import {
  Archive,
  Edit3,
  Eye,
  EyeOff,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Upload,
} from 'lucide-react';
import { formatInr, getAvailableStock } from '../../data/mockData';
import { Category, Product } from '../../types/marketplace';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

interface SellerProductsTabProps {
  products: Product[];
  assignedCategories?: Category[];
  onUpsertProduct: (params: {
    productId?: string;
    name: string;
    description: string;
    category: string;
    packInfo: string;
    brand?: string;
    sku?: string;
    pricePaise: number;
    lowStockThreshold: number;
    isActive: boolean;
    imageSrc: string;
  }) => string | null;
  onArchiveProduct: (productId: string) => string | null;
  onRestoreProduct?: (productId: string) => string | null;
  onRequestCategoryExpansion?: (requestedCategoryName: string, reason: string) => string | null;
  onUploadImage?: (file: File) => Promise<{ url: string | null; error: string | null }>;
}

type ProductFilter = 'all' | 'active' | 'out_of_stock' | 'low_stock' | 'hidden' | 'archived';

export const SellerProductsTab: React.FC<SellerProductsTabProps> = ({
  products,
  assignedCategories = [],
  onUpsertProduct,
  onArchiveProduct,
  onRestoreProduct,
  onRequestCategoryExpansion,
  onUploadImage,
}) => {
  const defaultCategory = assignedCategories[0]?.id || 'biscuits';
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showCatReq, setShowCatReq] = useState(false);
  const [reqCatName, setReqCatName] = useState('');
  const [reqCatReason, setReqCatReason] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState(defaultCategory);
  const [packInfo, setPackInfo] = useState('');
  const [brand, setBrand] = useState('');
  const [sku, setSku] = useState('');
  const [priceInr, setPriceInr] = useState('25');
  const [threshold, setThreshold] = useState('3');
  const [isActive, setIsActive] = useState(true);
  const [imageSrc, setImageSrc] = useState('/assets/bourbon-100g.jpg');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ProductFilter>('all');
  const [error, setError] = useState<string | null>(null);

  const openNew = () => {
    setEditingId(null);
    setName('');
    setDescription('');
    setCategory(defaultCategory);
    setPackInfo('');
    setBrand('');
    setSku('');
    setPriceInr('25');
    setThreshold('3');
    setIsActive(true);
    setImageSrc('/assets/bourbon-100g.jpg');
    setError(null);
    setShowForm(true);
  };

  const openEdit = (p: Product) => {
    setEditingId(p.id);
    setName(p.name);
    setDescription(p.description);
    setCategory(p.category);
    setPackInfo(p.packInfo);
    setBrand(p.brand || '');
    setSku(p.sku || '');
    setPriceInr(String(p.pricePaise / 100));
    setThreshold(String(p.lowStockThreshold));
    setIsActive(p.isActive);
    setImageSrc(p.imageSrc);
    setError(null);
    setShowForm(true);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (onUploadImage) {
      setError(null);
      const { url, error: uploadErr } = await onUploadImage(file);
      if (uploadErr || !url) {
        setError(uploadErr || 'Failed to upload product image');
        return;
      }
      setImageSrc(url);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImageSrc(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const pricePaise = Math.round(Number(priceInr) * 100);
    const err = onUpsertProduct({
      productId: editingId ?? undefined,
      name,
      description,
      category,
      packInfo,
      brand: brand.trim() || undefined,
      sku: sku.trim() || undefined,
      pricePaise,
      lowStockThreshold: Number(threshold) || 0,
      isActive,
      imageSrc,
    });
    if (err) {
      setError(err);
    } else {
      setShowForm(false);
    }
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (filter === 'archived') {
        if (!p.isArchived) return false;
      } else {
        if (p.isArchived) return false;
        const avail = getAvailableStock(p);
        if (filter === 'active' && !p.isActive) return false;
        if (filter === 'hidden' && p.isActive) return false;
        if (filter === 'out_of_stock' && avail > 0) return false;
        if (filter === 'low_stock' && (avail === 0 || avail > p.lowStockThreshold)) return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.brand && p.brand.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q))
      );
    });
  }, [products, filter, search]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs text-[#9CA3AF]">
            Authorized categories:{' '}
            <span className="text-[#D4AF37] font-medium">
              {assignedCategories.length > 0
                ? assignedCategories.map((c) => c.name).join(', ')
                : 'None assigned'}
            </span>
            . Changes publish immediately without admin approval.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {onRequestCategoryExpansion && (
            <Button variant="ghost" size="sm" onClick={() => setShowCatReq((v) => !v)}>
              <Sparkles className="h-3.5 w-3.5" />
              Request Category
            </Button>
          )}
          <Button variant="primary" size="sm" onClick={openNew}>
            <Plus className="h-4 w-4" />
            Add Product
          </Button>
        </div>
      </div>

      {showCatReq && onRequestCategoryExpansion && (
        <Card className="p-4 border-[#D4AF37]/30">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const err = onRequestCategoryExpansion(reqCatName, reqCatReason);
              if (err) setError(err);
              else {
                setReqCatName('');
                setReqCatReason('');
                setShowCatReq(false);
              }
            }}
            className="space-y-2.5"
          >
            <p className="text-xs font-semibold text-[#F5F5F5]">
              Request Super Admin to assign another category to your store
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                required
                value={reqCatName}
                onChange={(e) => setReqCatName(e.target.value)}
                placeholder="Category name (e.g. Beverages)"
                className="h-9 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
              />
              <input
                required
                value={reqCatReason}
                onChange={(e) => setReqCatReason(e.target.value)}
                placeholder="Reason (e.g. Adding cold coffee & juices)"
                className="h-9 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
              />
            </div>
            <div className="flex gap-2">
              <Button type="submit" variant="primary" size="sm">
                Submit Request
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowCatReq(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      {showForm ? (
        <Card className="p-4 sm:p-5">
          <form onSubmit={handleSubmit} className="space-y-3">
            <h3 className="font-display text-sm font-bold text-[#F5F5F5]">
              {editingId ? 'Edit Product' : 'New Product'}
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Product name"
                className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-sm text-[#F5F5F5]"
              />
              <input
                required
                value={packInfo}
                onChange={(e) => setPackInfo(e.target.value)}
                placeholder="Weight / pack size (e.g. 100g)"
                className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-sm text-[#F5F5F5]"
              />
              <input
                required
                type="number"
                step="0.5"
                min="1"
                value={priceInr}
                onChange={(e) => setPriceInr(e.target.value)}
                placeholder="Selling price (₹)"
                className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 font-mono text-sm text-[#F5F5F5]"
              />
              <input
                type="number"
                min="0"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                placeholder="Low-stock threshold"
                className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 font-mono text-sm text-[#F5F5F5]"
              />
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-sm text-[#F5F5F5]"
              >
                {assignedCategories.length > 0 ? (
                  assignedCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))
                ) : (
                  <option value={category}>{category}</option>
                )}
              </select>
              <label className="flex h-10 items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#9CA3AF] cursor-pointer">
                <span className="flex items-center gap-2">
                  <Upload className="h-4 w-4 text-[#D4AF37]" />
                  Upload Product Image
                </span>
                <img src={imageSrc} alt="Preview" className="h-7 w-7 rounded object-contain" />
                <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
              </label>
              <input
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="Brand (optional, e.g. Britannia)"
                className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-sm text-[#F5F5F5]"
              />
              <input
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="SKU (optional)"
                className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-sm text-[#F5F5F5]"
              />
            </div>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short description"
              className="h-10 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-sm text-[#F5F5F5]"
            />
            <label className="flex items-center gap-2 text-xs text-[#F5F5F5]">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              Visible to customers on storefront
            </label>
            {error ? <p className="text-xs text-red-400">{error}</p> : null}
            <div className="flex gap-2">
              <Button type="submit" variant="primary" size="sm">
                Save & Publish
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#9CA3AF]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search products, brand, SKU..."
            className="h-9 w-full rounded-xl border border-white/10 bg-[#0B0B0D] pl-9 pr-3 text-xs text-[#F5F5F5]"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'active', label: 'Active' },
              { id: 'low_stock', label: 'Low Stock' },
              { id: 'out_of_stock', label: 'Out of Stock' },
              { id: 'hidden', label: 'Hidden' },
              { id: 'archived', label: 'Archived' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition cursor-pointer ${
                filter === f.id
                  ? 'bg-[#D4AF37] text-black'
                  : 'border border-white/10 bg-[#19191F] text-[#9CA3AF] hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {error && !showForm ? <p className="text-xs text-red-400">{error}</p> : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {filteredProducts.map((p) => {
          const avail = getAvailableStock(p);
          return (
            <Card key={p.id} className="flex items-center justify-between gap-3 p-4">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={p.imageSrc}
                  alt={p.name}
                  className="h-12 w-12 rounded-xl bg-[#0B0B0D] object-contain p-1"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate font-display text-sm font-semibold text-[#F5F5F5]">
                      {p.name}
                    </p>
                    {p.isArchived ? (
                      <Badge variant="danger">Archived</Badge>
                    ) : (
                      <Badge variant={p.isActive ? 'success' : 'neutral'}>
                        {p.isActive ? 'Live' : 'Hidden'}
                      </Badge>
                    )}
                    {avail === 0 && !p.isArchived && <Badge variant="warning">Out</Badge>}
                  </div>
                  <p className="text-xs text-[#9CA3AF]">
                    {p.packInfo} • {formatInr(p.pricePaise)} • {avail} avail • {p.category}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!p.isArchived ? (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        onUpsertProduct({
                          productId: p.id,
                          name: p.name,
                          description: p.description,
                          category: p.category,
                          packInfo: p.packInfo,
                          brand: p.brand,
                          sku: p.sku,
                          pricePaise: p.pricePaise,
                          lowStockThreshold: p.lowStockThreshold,
                          isActive: !p.isActive,
                          imageSrc: p.imageSrc,
                        })
                      }
                      aria-label={p.isActive ? `Hide ${p.name}` : `Show ${p.name}`}
                      title={p.isActive ? 'Hide from store' : 'Show on store'}
                      className="rounded-lg border border-white/10 p-2 text-[#9CA3AF] hover:text-[#D4AF37] cursor-pointer"
                    >
                      {p.isActive ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      aria-label={`Edit ${p.name}`}
                      className="rounded-lg border border-white/10 p-2 text-[#9CA3AF] hover:text-[#D4AF37] cursor-pointer"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const err = onArchiveProduct(p.id);
                        if (err) setError(err);
                      }}
                      aria-label={`Archive ${p.name}`}
                      className="rounded-lg border border-white/10 p-2 text-[#9CA3AF] hover:text-red-400 cursor-pointer"
                    >
                      <Archive className="h-4 w-4" />
                    </button>
                  </>
                ) : (
                  onRestoreProduct && (
                    <button
                      type="button"
                      onClick={() => {
                        const err = onRestoreProduct(p.id);
                        if (err) setError(err);
                      }}
                      aria-label={`Restore ${p.name}`}
                      className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-emerald-400 hover:bg-emerald-500/10 cursor-pointer flex items-center gap-1"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Restore
                    </button>
                  )
                )}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
};
