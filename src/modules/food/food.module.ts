import { Module } from '@nestjs/common'
import { FoodController } from './controllers/food.controller'
import { PruneDeletedFoodJob } from './jobs/prune-deleted-food.job'
import { FoodRepository } from './repositories/food.repository'
import { FoodFavoritesRepository } from './repositories/food-favorites.repository'
import { PlannedMealRepository } from './repositories/planned-meal.repository'
import { FoodSyncService } from './services/food-sync.service'

@Module({
  controllers: [FoodController],
  providers: [FoodRepository, PlannedMealRepository, FoodFavoritesRepository, FoodSyncService, PruneDeletedFoodJob],
})
export class FoodModule {}
