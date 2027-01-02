export const DEFAULT_CATEGORIES = [
  { name: 'Makanan', type: 'EXPENSE', color: '#F44336' },
  { name: 'Transportasi', type: 'EXPENSE', color: '#FF9800' },
  { name: 'Hiburan', type: 'EXPENSE', color: '#9C27B0' },
  { name: 'Belanja', type: 'EXPENSE', color: '#4CAF50' },
  { name: 'Tagihan', type: 'EXPENSE', color: '#2196F3' },
  { name: 'Kebutuhan', type: 'EXPENSE', color: '#607D8B' },
  { name: 'Gaji', type: 'INCOME', color: '#4CAF50' },
  { name: 'Bonus', type: 'INCOME', color: '#8BC34A' },
  { name: 'Hadiah', type: 'INCOME', color: '#CDDC39' },
  { name: 'Pendapatan Lain', type: 'INCOME', color: '#009688' },
]

export function initialData() {
  return {
    wallets: { create: { name: 'Dompet Utama', balance: 0, isDefault: true } },
    categories: { create: DEFAULT_CATEGORIES },
  }
}
