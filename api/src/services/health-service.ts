import { prisma } from '../repositories/prisma'

class HealthService {
  async check(): Promise<void> {
    await prisma.$queryRaw`SELECT 1`
  }
}

export const healthService = new HealthService()
