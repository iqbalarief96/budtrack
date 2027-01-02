'use client';

import React, { useState, useRef } from 'react';
import { FiCamera, FiUpload, FiX, FiCheck, FiLoader } from 'react-icons/fi';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';

interface ReceiptScannerProps {
    onScanComplete: (data: any) => void;
}

const MODELS = [
    { id: 'rapidocr', name: 'RapidOCR lokal', provider: 'local' },
    { id: 'openai/gpt-4o', name: '✨ GPT-4o (Best Quality - Recommended)', provider: 'openai' },
    { id: 'google-vision-ai', name: '🚀 Google Vision + AI Pengaturan (Cepat & Akurat!)', provider: 'hybrid' },
    { id: 'custom-endpoint', name: '🔌 Custom Endpoint (model dari Pengaturan)', provider: 'custom' },
    { id: 'openai/gpt-4o-mini', name: 'GPT-4o Mini (Lebih murah)', provider: 'openai' },
    { id: 'google/gemini-2.0-flash-exp:free', name: 'Gemini 2.0 Flash (Gratis)', provider: 'openrouter' },
    { id: 'google/gemini-flash-1.5', name: 'Gemini 1.5 Flash (Butuh Gemini API key)', provider: 'google' },
    { id: 'google-vision', name: '⚡ Google Cloud Vision (Tercepat tapi kurang akurat)', provider: 'google-vision' },
];

const MODEL_DESCRIPTIONS: Record<string, string> = {
    'openai/gpt-4o': 'AI vision terbaik! Sangat akurat untuk semua jenis struk. Recommended untuk hasil terbaik.',
    'google-vision-ai': 'Hybrid: Google Vision (OCR cepat) + AI dari Pengaturan (DeepSeek / Custom Endpoint / dll) buat parsing. Butuh Google Vision credentials + AI yang udah diatur.',
    'custom-endpoint': 'Kirim foto struk ke Custom Endpoint lo pakai model yang dipilih di Pengaturan. Model-nya harus bisa baca gambar (vision).',
    'openai/gpt-4o-mini': 'Versi lebih murah dari GPT-4o, masih sangat akurat.',
    'google/gemini-2.0-flash-exp:free': 'Model gratis dari Google. Akurat dan cepat, bisa rate-limited saat ramai.',
    'google/gemini-flash-1.5': 'Model Gemini yang cepat dan akurat. Butuh Gemini API key.',
    'google-vision': 'OCR tercepat (1-2 detik) tapi parsing basic. Cocok untuk struk simple. Butuh setup credentials di Settings.',
};

export function ReceiptScanner({ onScanComplete }: ReceiptScannerProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [isScanning, setIsScanning] = useState(false);
    const [selectedModel, setSelectedModel] = useState(MODELS[0].id);
    const [showVisionWarning, setShowVisionWarning] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    // Compress image to fit under maxSize (in bytes)
    const compressImage = async (file: File, maxSize: number = 4 * 1024 * 1024): Promise<string> => {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.readAsDataURL(file);
            reader.onerror = reject;
            reader.onload = (e) => {
                const img = new Image();
                img.src = e.target?.result as string;
                img.onerror = reject;
                img.onload = () => {
                    const canvas = document.createElement('canvas');
                    const ctx = canvas.getContext('2d');
                    if (!ctx) {
                        reject(new Error('Canvas not supported'));
                        return;
                    }

                    // Calculate new dimensions (max 2048px on longest side for receipt OCR)
                    let width = img.width;
                    let height = img.height;
                    const maxDimension = 2048;

                    if (width > maxDimension || height > maxDimension) {
                        if (width > height) {
                            height = (height / width) * maxDimension;
                            width = maxDimension;
                        } else {
                            width = (width / height) * maxDimension;
                            height = maxDimension;
                        }
                    }

                    canvas.width = width;
                    canvas.height = height;
                    ctx.drawImage(img, 0, 0, width, height);

                    // Try different quality levels to get under maxSize
                    let quality = 0.9;
                    let base64 = '';
                    let attempts = 0;
                    const maxAttempts = 5;

                    const tryCompress = () => {
                        try {
                            const dataUrl = canvas.toDataURL('image/jpeg', quality);

                            // Extract and sanitize base64 string (remove any whitespace/newlines)
                            const parts = dataUrl.split(',');
                            if (parts.length !== 2) {
                                reject(new Error('Format data URL tidak valid'));
                                return;
                            }

                            // Aggressive sanitization for iOS compatibility
                            // Remove all whitespace, newlines, and non-base64 characters
                            base64 = parts[1]
                                .replace(/\s+/g, '')  // Remove all whitespace
                                .replace(/\r?\n|\r/g, '')  // Remove newlines
                                .replace(/[^A-Za-z0-9+/=]/g, '')  // Keep only valid base64 chars
                                .trim();


                            // Basic validation - just check if we have data
                            if (!base64 || base64.length < 100) {
                                reject(new Error('Data gambar tidak valid'));
                                return;
                            }

                            // Note: Canvas toDataURL() already adds proper base64 padding
                            // No need to add manual padding

                            // Check size (base64 is ~1.37x original size)
                            const estimatedSize = (base64.length * 3) / 4;

                            if (estimatedSize <= maxSize || quality <= 0.5 || attempts >= maxAttempts) {
                                resolve(base64);
                            } else {
                                attempts++;
                                quality -= 0.1;
                                tryCompress();
                            }
                        } catch (err) {
                            reject(err);
                        }
                    };

                    try {
                        tryCompress();
                    } catch (err) {
                        reject(err);
                    }
                };
            };
        });
    };

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        // Check if it's an image
        if (!file.type.startsWith('image/')) {
            toast.error('File harus berupa gambar');
            return;
        }

        setIsScanning(true);

        // iOS Safari workaround: Skip compression and send file directly
        // Modern iOS Safari (13+) reports as "Mac" with touch support
        const isIOS = (/iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as any).MSStream) ||
                     (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);


        if (isIOS) {
            // iOS: Compress and send as Blob to avoid base64 atob() issues
            try {
                toast.info('Memproses gambar...');

                // Compress image to under 4MB using Canvas
                const reader = new FileReader();
                reader.readAsDataURL(file);

                const compressedBlob = await new Promise<Blob>((resolve, reject) => {
                    reader.onerror = reject;
                    reader.onload = (e) => {
                        const img = new Image();
                        img.src = e.target?.result as string;
                        img.onerror = reject;
                        img.onload = () => {
                            const canvas = document.createElement('canvas');
                            const ctx = canvas.getContext('2d');
                            if (!ctx) {
                                reject(new Error('Canvas not supported'));
                                return;
                            }

                            // Calculate new dimensions (max 2048px)
                            let width = img.width;
                            let height = img.height;
                            const maxDimension = 2048;

                            if (width > maxDimension || height > maxDimension) {
                                if (width > height) {
                                    height = (height / width) * maxDimension;
                                    width = maxDimension;
                                } else {
                                    width = (width / height) * maxDimension;
                                    height = maxDimension;
                                }
                            }

                            canvas.width = width;
                            canvas.height = height;
                            ctx.drawImage(img, 0, 0, width, height);

                            // Convert to Blob with quality adjustment
                            canvas.toBlob((blob) => {
                                if (!blob) {
                                    reject(new Error('Failed to create blob'));
                                    return;
                                }
                                resolve(blob);
                            }, 'image/jpeg', 0.8); // Start with 0.8 quality
                        };
                    };
                });


                const formData = new FormData();
                formData.append('file', compressedBlob, 'receipt.jpg');
                formData.append('model', selectedModel);

                const response = await fetch('/api/scan-receipt', {
                    method: 'POST',
                    body: formData
                });


                if (!response.ok) {
                    let errorText = '';
                    try {
                        const error = await response.json();
                        errorText = error.error || 'Gagal memproses struk';
                    } catch (parseError) {
                        errorText = await response.text();
                    }
                    throw new Error(errorText || 'Gagal memproses struk');
                }

                const data = await response.json();

                onScanComplete(data);
                setIsOpen(false);
                toast.success('Struk berhasil diproses!');
            } catch (error) {

                const errorMessage = error instanceof Error ? error.message : 'Gagal memproses struk';
                toast.error(errorMessage);
            } finally {
                setIsScanning(false);
                if (fileInputRef.current) {
                    fileInputRef.current.value = '';
                }
            }
            return;
        }

        // Non-iOS: Use compression
        try {
            toast.info('Memproses gambar...');
            const base64 = await compressImage(file);

            // Final validation before sending
            if (!base64 || base64.length < 100) {
                throw new Error('Gambar terlalu kecil atau tidak valid');
            }


            // iOS Safari compatibility: Validate base64 before sending
            try {
                // Test if base64 is valid by attempting to decode a small portion
                const testString = base64.substring(0, Math.min(100, base64.length));
                if (!/^[A-Za-z0-9+/]*={0,2}$/.test(testString)) {
                    throw new Error('Invalid base64 characters detected');
                }
            } catch (validationError) {
                throw new Error('Gagal memvalidasi data gambar. Coba lagi.');
            }

            // iOS Safari workaround: Convert base64 to Blob and send as FormData
            // iOS Safari has issues with large base64 strings in JSON

            let byteCharacters;
            try {
                byteCharacters = atob(base64);
            } catch (atobError) {
                throw new Error('Gagal decode gambar. Error: ' + (atobError instanceof Error ? atobError.message : 'Unknown'));
            }

            const byteNumbers = new Array(byteCharacters.length);
            for (let i = 0; i < byteCharacters.length; i++) {
                byteNumbers[i] = byteCharacters.charCodeAt(i);
            }
            const byteArray = new Uint8Array(byteNumbers);
            const blob = new Blob([byteArray], { type: 'image/jpeg' });

            const formData = new FormData();
            formData.append('file', blob, 'receipt.jpg');
            formData.append('model', selectedModel);


            const response = await fetch('/api/scan-receipt', {
                method: 'POST',
                body: formData  // No Content-Type header - browser sets it with boundary
            });

            if (!response.ok) {
                const error = await response.json();
                throw new Error(error.error || 'Gagal memproses struk');
            }

            const data = await response.json();
            onScanComplete(data);
            setIsOpen(false);
            toast.success('Struk berhasil diproses!');
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : 'Gagal memproses struk';
            toast.error(errorMessage);
        } finally {
            setIsScanning(false);
            if (fileInputRef.current) {
                fileInputRef.current.value = '';
            }
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={setIsOpen}>
            <DialogTrigger asChild>
                <Button variant="outline" className="gap-2">
                    <FiCamera className="w-4 h-4" />
                    Scan Struk
                </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Scan Struk Belanja</DialogTitle>
                </DialogHeader>

                <div className="space-y-4 py-4">
                    <div className="space-y-2">
                        <label className="text-sm font-medium">Metode pemindaian</label>
                        <Select value={selectedModel} onValueChange={setSelectedModel}>
                            <SelectTrigger>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {MODELS.map(model => (
                                    <SelectItem key={model.id} value={model.id}>
                                        {model.name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <p className="text-xs text-muted-foreground">
                            RapidOCR berjalan di server BudTrack. Pilihan lain hanya dipakai jika hasil lokal belum lengkap dan izin struk aktif di Settings → Security.
                        </p>
                        {MODEL_DESCRIPTIONS[selectedModel] && (
                            <p className="text-xs text-blue-600 dark:text-blue-400 mt-1">
                                ℹ️ {MODEL_DESCRIPTIONS[selectedModel]}
                            </p>
                        )}
                        {(selectedModel === 'google-vision' || selectedModel === 'google-vision-ai') && (
                            <p className="text-xs text-amber-600 dark:text-amber-400 mt-2 p-2 bg-amber-50 dark:bg-amber-900/20 rounded">
                                ⚠️ Butuh Google Vision credentials + billing enabled. Jika belum setup, pakai GPT-4o atau Gemini.
                            </p>
                        )}
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <Button
                            variant="outline"
                            className="h-24 flex flex-col gap-2"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={isScanning}
                        >
                            {isScanning ? (
                                <FiLoader className="w-6 h-6 animate-spin" />
                            ) : (
                                <FiUpload className="w-6 h-6" />
                            )}
                            <span>Upload Foto</span>
                        </Button>

                        <label htmlFor="camera-input" className="cursor-pointer">
                            <Button
                                type="button"
                                variant="outline"
                                className="h-24 flex flex-col gap-2 w-full"
                                disabled={isScanning}
                                onClick={() => document.getElementById('camera-input')?.click()}
                            >
                                {isScanning ? (
                                    <FiLoader className="w-6 h-6 animate-spin" />
                                ) : (
                                    <FiCamera className="w-6 h-6" />
                                )}
                                <span>Ambil Foto</span>
                            </Button>
                        </label>
                    </div>

                    {/* Upload file input */}
                    <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        ref={fileInputRef}
                        onChange={handleFileChange}
                    />

                    {/* Camera capture input (mobile only) */}
                    <input
                        id="camera-input"
                        type="file"
                        accept="image/*"
                        capture="environment"
                        className="hidden"
                        onChange={handleFileChange}
                    />
                </div>
            </DialogContent>
        </Dialog>
    );
}
