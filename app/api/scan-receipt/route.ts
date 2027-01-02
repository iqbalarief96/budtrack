import { localReceipt, recognize } from '@/lib/rapid-ocr'
import { consentRequired } from '@/lib/privacy-consent'
import { visionPath } from '@/lib/settings-privacy'
import { cleanOcrImage, maxOcrRequest } from '@/lib/ocr-image'
import { tooLarge } from '@/lib/account-guard'
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { processReceipt } from '@/lib/receipt-scanner';
import { resolveProviderApiKey } from '@/lib/ai-settings';

export async function POST(request: NextRequest) {
    try {

        const session = await getServerSession(authOptions);
        if (!session?.user?.id) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }


        if (await tooLarge(request, maxOcrRequest)) return NextResponse.json({ error: 'File terlalu besar' }, { status: 413 })

        // Support both JSON (ReceiptScanner.tsx) and FormData (ScanReceiptButton.tsx)
        const contentType = request.headers.get('content-type') || '';
        let imageBase64: string;
        let model: string | null = null;

        if (contentType.includes('application/json')) {
            // Handle JSON request (ReceiptScanner.tsx)
            const body = await request.json();
            imageBase64 = body.imageBase64;
            model = body.model || null;

            if (!imageBase64) {
                return NextResponse.json({ error: 'Image base64 is required' }, { status: 400 });
            }
        } else {
            // Handle FormData request (ScanReceiptButton.tsx)
            const formData = await request.formData();
            const file = formData.get('file') as File;
            model = formData.get('model') as string | null;

            if (!(file instanceof Blob)) {
                return NextResponse.json({ error: 'Image file is required' }, { status: 400 });
            }

            // Convert file to base64
            const bytes = await file.arrayBuffer();
            const buffer = Buffer.from(bytes);
            imageBase64 = `data:${file.type};base64,${buffer.toString('base64')}`;
        }

        imageBase64 = (await cleanOcrImage(imageBase64)) ?? ''
        if (!imageBase64) return NextResponse.json({ success: false, error: 'Gunakan JPEG, PNG atau WebP valid, maksimal 8 MiB dan 24 MP.' }, { status: 400 })

        const lines = await recognize(imageBase64).catch(() => null)
        if (!lines) return NextResponse.json({ success: false, error: 'OCR lokal sibuk atau tidak tersedia. Coba lagi.' }, { status: 503 })
        const local = localReceipt(lines)
        if (local) return NextResponse.json({ success: true, engine: 'rapidocr', data: local, message: 'RapidOCR: periksa tanggal, barang dan total sebelum menyimpan.' })
        if (!model || model === 'rapidocr') return NextResponse.json({ success: false, error: 'Total atau rincian belum cocok. Coba foto lebih jelas atau pilih AI cadangan.' }, { status: 422 })
        const denied = await consentRequired(session.user.id, 'receipt')
        if (denied) return denied

        // Fetch user settings to get API keys
        const userSettings = await prisma.userSettings.findUnique({
            where: { userId: session.user.id }
        });

        if (!userSettings) {
            return NextResponse.json({ error: 'Settings not found. Please configure your AI settings first.' }, { status: 404 });
        }

        const keys = {
            openaiApiKey: userSettings.openaiApiKey,
            geminiApiKey: userSettings.geminiApiKey,
            defaultApiKey: userSettings.apiKey,
            defaultProvider: userSettings.provider,
            googleVisionCredentials: userSettings.googleVisionCredentials === visionPath(session.user.id) ? userSettings.googleVisionCredentials : null,
            providerApiKey: resolveProviderApiKey(userSettings),
            customEndpoint: userSettings.provider === 'custom' ? userSettings.customEndpoint : null,
            selectedModel: userSettings.selectedModel
        };

        if (model !== null && (typeof model !== 'string' || model.length > 128)) return NextResponse.json({ error: 'Invalid model' }, { status: 400 })
        const receiptData = await processReceipt(imageBase64, model, keys);

        // Return extracted data for preview (don't save yet)
        return NextResponse.json({
            success: true,
            engine: 'vision',
            data: receiptData,
            message: `Receipt scanned! Found ${receiptData.items.length} items.`
        });
    } catch (error) {
        return NextResponse.json(
            { error: 'Failed to scan receipt' },
            { status: 500 }
        );
    }
}
