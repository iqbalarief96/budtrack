import prisma from '@/lib/prisma';

/**
 * Fungsi untuk auto track transaksi ke goal yang sesuai dengan kategori
 */
export async function autoTrackTransactionToGoals(
  transactionId: string,
  categoryId: string | null,
  userId: string,
  amount: number,
  type: string,
  description: string | null,
  date: Date
) {
  // Skip jika tidak ada kategori
  if (!categoryId) return;
  
  try {
    // Ambil data kategori
    const category = await prisma.category.findUnique({
      where: { id: categoryId }
    });
    
    if (!category) return;
    
    // Cari goals yang melacak kategori ini.
    // Catatan: beberapa environment belum memiliki tabel GoalCategory.
    let goalCategories: Array<{
      goalId: string;
      goalType?: string | null;
      name?: string | null;
      current?: number | null;
      target?: number | null;
      status?: string | null;
    }> = [];

    try {
      const results = await prisma.$queryRaw<
        Array<{
          goalId: string;
          goalType?: string | null;
          name?: string | null;
          current?: number | null;
          target?: number | null;
          status?: string | null;
        }>
      >`
        SELECT g.id as goalId, g.category as goalType, g.name, g.current, g.target, g.status
        FROM "Goal" g
        JOIN "GoalCategory" gc ON g.id = gc."goalId"
        WHERE gc."categoryId" = ${categoryId}
          AND g."userId" = ${userId}
          AND g.status = 'ONGOING'
      `;

      goalCategories = Array.isArray(results) ? results : [];
    } catch (rawError: any) {
      const isMissingJoinTable =
        rawError?.code === 'P2010' &&
        typeof rawError?.meta?.message === 'string' &&
        rawError.meta.message.includes('GoalCategory');

      if (isMissingJoinTable) {
        console.warn(
          '[autoTrackTransactionToGoals] GoalCategory table tidak ditemukan. Melewati auto tracking untuk kategori ini.'
        );
        return;
      }

      throw rawError;
    }
    if (goalCategories.length === 0) {
      return; // Tidak ada goal yang melacak kategori ini
    }
    
    console.log('Found goals tracking category:', goalCategories);
    
    // Untuk setiap goal yang terkait, buat activity
    for (const goal of goalCategories) {
      try {
        const goalId = goal.goalId;
        const goalType = goal.goalType || 'SAVINGS'; // Default ke SAVINGS jika tidak ada type
        
        console.log('Processing goal:', { goalId, name: goal.name, type: goalType });
        
        // Tentukan jumlah yang ditambahkan ke goal
        let activityAmount = 0;
        
        // Logika baru: Tergantung tipe goal
        // 1. Goal SAVINGS (menabung): 
        //    - INCOME menambah (positif)
        //    - EXPENSE mengurangi (negatif)
        // 2. Goal SPENDING_LIMIT (limit pengeluaran):
        //    - EXPENSE menambah progress (positif) karena mendekati limit
        //    - INCOME tidak berpengaruh (0)
        
        if (goalType === 'SPENDING_LIMIT' || goalType === 'DEBT_REPAYMENT') {
          // Untuk tipe spending limit atau pelunasan hutang
          if (type === 'EXPENSE') {
            activityAmount = amount; // Expense menambah progress
          } else {
            activityAmount = 0; // Income tidak berpengaruh
          }
        } else {
          // Untuk tipe savings atau investasi (default)
          if (type === 'INCOME') {
            activityAmount = amount; // Income menambah tabungan
          } else {
            // Khusus kategori SAVINGS, expense tetap menambah
            if (category.type === 'SAVINGS') {
              activityAmount = amount;
            } else {
              activityAmount = -amount; // Expense lain mengurangi
            }
          }
        }
        
        console.log('Calculated activity amount:', { 
          transactionType: type, 
          categoryType: category.type, 
          goalType, 
          amount, 
          activityAmount 
        });
        
        // Bump progress with an atomic conditional update: two captures
        // landing at once must never lose an increment or exceed a completed
        // goal. Activity, progress, status and the transaction link share one
        // transaction so a partial failure cannot leave them out of sync.
        await prisma.$transaction(async (tx) => {
          const bumped = await tx.goal.updateMany({
            where: { id: goalId, status: 'ONGOING' },
            data: { current: { increment: activityAmount } },
          });
          if (bumped.count === 0) return;

          await tx.goalActivity.create({
            data: {
              goalId,
              amount: activityAmount,
              description: `Auto-tracked transaction: ${description || type}`,
              date,
              transactionId: transactionId,
              userId
            }
          });

          const updatedGoal = await tx.goal.findUnique({
            where: { id: goalId },
            select: { current: true, target: true },
          });
          if (!updatedGoal) return;

          await tx.goal.update({
            where: { id: goalId },
            data: {
              status: updatedGoal.current >= updatedGoal.target ? 'COMPLETED' : 'ONGOING'
            }
          });

          await tx.transaction.update({
            where: { id: transactionId },
            data: { goalId }
          });
        });
        
        console.log(`Transaksi #${transactionId} berhasil di-track ke goal #${goalId}`);
      } catch (innerError) {
        console.error(`Error processing goal ${goal.goalId}:`, innerError);
        // Continue to next goal instead of failing entire process
      }
    }
  } catch (error) {
    console.error('Error auto-tracking transaction to goals:', error);
    // Jangan throw error di sini supaya proses transaksi tetap berjalan
  }
} 
