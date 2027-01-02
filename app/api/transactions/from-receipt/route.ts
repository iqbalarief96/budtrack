import { tooLarge } from '@/lib/account-guard'
import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { ReceiptData } from '@/lib/receipt-scanner'

// POST /api/transactions/from-receipt - Save confirmed receipt data
export async function POST(request: NextRequest) {
  try {

    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    if (await tooLarge(request, 512 * 1024)) return NextResponse.json({ error: 'File terlalu besar' }, { status: 413 })

    const body = await request.json()
    if (body?.confirmed !== true) return NextResponse.json({ error: 'Konfirmasi struk diperlukan.' }, { status: 400 })
    const { data, walletId, categoryId } = body as {
      data: ReceiptData
      walletId: string
      categoryId?: string
    }

    // Validate data
    if (!data || !data.transaction || !Array.isArray(data.items) || !data.items.length || data.items.length > 500 ||
        !Number.isFinite(data.transaction.total_amount) || data.transaction.total_amount <= 0 || !walletId) {
      return NextResponse.json(
        { error: 'Invalid data. Missing required fields.' },
        { status: 400 }
      )
    }

    // Verify wallet belongs to user
    const wallet = await prisma.wallet.findFirst({
      where: {
        id: walletId,
        userId: session.user.id,
      },
    })

    if (!wallet) {
      return NextResponse.json({ error: 'Wallet not found' }, { status: 404 })
    }

    // Get or create category
    let category
    if (categoryId) {
      category = await prisma.category.findFirst({
        where: {
          id: categoryId,
          userId: session.user.id,
        },
      })
    }

    if (!category) {
      // Create default "Belanja" category
      category = await prisma.category.create({
        data: {
          userId: session.user.id,
          name: 'Belanja',
          type: 'EXPENSE',
          icon: '🛒',
          color: '#10B981',
        },
      })
    }

    // Create transaction with items in a single database operation
    const transaction = await prisma.transaction.create({
      data: {
        userId: session.user.id,
        walletId: wallet.id,
        categoryId: category.id,
        description: data.transaction.description,
        amount: data.transaction.total_amount,
        date: new Date(data.transaction.date),
        type: 'EXPENSE',
        // Create items inline using nested create
        items: {
          create: data.items.map((item, index) => ({
            name: item.name,
            quantity: item.quantity,
            unitPrice: item.unit_price,
            totalPrice: item.total_price,
            notes: item.notes || null,
            category: item.category || null,
            order: index,
          })),
        },
      },
      include: {
        items: true,
        wallet: true,
        category: true,
      },
    })

    return NextResponse.json({
      success: true,
      transaction,
      message: `Transaction created with ${transaction.items.length} items!`,
    })
  } catch (error) {
    return NextResponse.json(
      { error: 'Failed to create transaction' },
      { status: 500 }
    )
  }
}
