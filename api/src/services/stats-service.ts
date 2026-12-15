import { prisma } from '../repositories/prisma'

type Stats = {
  byStatus: Record<string, number>
  byCategory: Record<string, number>
  byPriority: Record<string, number>
}

class StatsService {
  async getStats(): Promise<Stats> {
    const [statusRows, categoryRows, priorityRows] = await Promise.all([
      prisma.ticket.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.ticket.groupBy({ by: ['category'], _count: { _all: true } }),
      prisma.ticket.groupBy({ by: ['priority'], _count: { _all: true } }),
    ])

    const byStatus: Record<string, number> = { open: 0, in_progress: 0, resolved: 0 }
    statusRows.forEach((row) => {
      byStatus[row.status] = row._count._all
    })

    const byCategory: Record<string, number> = { billing: 0, technical: 0, account: 0, other: 0, untriaged: 0 }
    categoryRows.forEach((row) => {
      byCategory[row.category || 'untriaged'] = row._count._all
    })

    const byPriority: Record<string, number> = { low: 0, medium: 0, high: 0, urgent: 0, untriaged: 0 }
    priorityRows.forEach((row) => {
      byPriority[row.priority || 'untriaged'] = row._count._all
    })

    return { byStatus, byCategory, byPriority }
  }
}

export const statsService = new StatsService()
