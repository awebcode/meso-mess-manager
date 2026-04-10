import { Injectable } from "@nestjs/common";
import { SettlementRepository } from "../repositories/settlement.repository";
import { PrismaService } from "@/common/prisma/prisma.service";

@Injectable()
export class SettlementService {
  constructor(
    private readonly settlementRepository: SettlementRepository,
    private readonly prisma: PrismaService,
  ) {}

  async getSettlement(monthId: string) {
    let settlement = await this.settlementRepository.findByMonthId(monthId);

    if (!settlement) {
      // Calculate settlement if not exists
      settlement = await this.calculateSettlement(monthId);
    }

    return settlement;
  }

  async calculateSettlement(monthId: string) {
      const month = await this.prisma.month.findUnique({
      where: { id: monthId },
      include: {
        meals: true,
        costs: {
          include: {
            distribution: true,
          },
        },
        deposits: true,
      },
      });

      if (!month) return null;

      // Detailed per-member breakdown
      const memberData: Record<
      string,
      { meals: number; cost: number; deposit: number; balance: number }
      > = {};

      // 1. Calculate Meals per member
      let totalMeals = 0;
      month.meals.forEach((meal) => {
      if (!memberData[meal.memberId]) {
        memberData[meal.memberId] = {
          meals: 0,
          cost: 0,
          deposit: 0,
          balance: 0,
        };
      }
      const mealCount = meal.breakfast + meal.lunch + meal.dinner;
      memberData[meal.memberId].meals += mealCount;
      totalMeals += mealCount;
      });

      // 2. Calculate Costs (Shared vs Individual)
      let totalCost = 0;
      month.costs.forEach((cost) => {
      totalCost += cost.amount;
      cost.distribution.forEach((dist) => {
        if (!memberData[dist.memberId]) {
          memberData[dist.memberId] = {
            meals: 0,
            cost: 0,
            deposit: 0,
            balance: 0,
          };
        }
        memberData[dist.memberId].cost += dist.amount;
      });
      });

      // 3. Calculate Deposits
      let totalDeposit = 0;
      month.deposits.forEach((deposit) => {
      if (!memberData[deposit.memberId]) {
        memberData[deposit.memberId] = {
          meals: 0,
          cost: 0,
          deposit: 0,
          balance: 0,
        };
      }
      memberData[deposit.memberId].deposit += deposit.amount;
      totalDeposit += deposit.amount;
      });

      // 4. Calculate Meal Rate and Final Balances
      const mealRate = totalMeals > 0 ? totalCost / totalMeals : 0;

      // Final pass to set balances
      Object.keys(memberData).forEach((memberId) => {
      const m = memberData[memberId];
      // Balance = Deposit - Total Cost (Individual + Share of meals? Wait, our distribution already includes shared cost split)
      // Actually, the previous logic split shared costs among all members in CostsService.
      // So 'm.cost' already includes member's share of shared costs AND individual costs.
      m.balance = m.deposit - m.cost;
      });

      return this.settlementRepository.create({
      totalMealCost: 0,
      monthId,
      totalMeals,
      totalCost,
      mealRate,
      totalDeposit,
      memberBalances: JSON.stringify(memberData),
      });
  }
}
