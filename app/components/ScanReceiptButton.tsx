'use client';

import React, { useState, useRef } from 'react';
import { FiCamera, FiUpload, FiLoader } from 'react-icons/fi';
import { toast } from 'sonner';

type ReceiptAttachmentDraft = {
    fileName: string;
    mimeType: string;
    size: number;
    source: string;
    metadata: Record<string, unknown>;
};

interface ScanReceiptButtonProps {
    onScanSuccess: (data: { amount: number; date: string; merchant: string; categoryId: string | null; receiptAttachment?: ReceiptAttachmentDraft }) => void;
    className?: string;
}

export default function ScanReceiptButton({ onScanSuccess, className = '' }: ScanReceiptButtonProps) {
    const [isScanning, setIsScanning] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;


        setIsScanning(true);
        const formData = new FormData();
        formData.append('file', file);

        try {
            const response = await fetch('/api/scan-receipt', {
                method: 'POST',
                body: formData,
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error || 'Failed to scan receipt');
            }

            toast.success('Struk berhasil dipindai!');
            onScanSuccess({
                amount: Number(data.data.transaction.total_amount),
                date: data.data.transaction.date,
                merchant: data.data.transaction.store_name,
                categoryId: null,
                receiptAttachment: {
                    fileName: file.name,
                    mimeType: file.type || 'application/octet-stream',
                    size: file.size,
                    source: 'receipt_scan',
                    metadata: {
                        lastModified: file.lastModified,
                        scannedAt: new Date().toISOString(),
                        parser: data.engine,
                    },
                },
            });
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Gagal memindai struk');
        } finally {
            setIsScanning(false);
            if (fileInputRef.current) {
                fileInputRef.current.value = '';
            }
        }
    };

    return (
        <div className={`relative ${className}`}>
            <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                ref={fileInputRef}
                onChange={handleFileChange}
            />
            <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isScanning}
                className="flex items-center gap-2 px-3 py-2 text-sm font-medium text-blue-600 bg-blue-50 rounded-lg hover:bg-blue-100 disabled:opacity-50 transition-colors"
            >
                {isScanning ? (
                    <>
                        <FiLoader className="animate-spin" />
                        <span>Memindai...</span>
                    </>
                ) : (
                    <>
                        <FiCamera />
                        <span>Scan Struk</span>
                    </>
                )}
            </button>
        </div>
    );
}
