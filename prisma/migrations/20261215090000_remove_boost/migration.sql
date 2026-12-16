-- Meri Boost is gone from this API: drop its tables and types. Receipt files and all Meri data stay.

-- Notifications about Boost orders (their recipients' copies cascade with them).
DELETE FROM "NotificationBatch" WHERE "kind" = 'ORDER_UPDATE';


-- AlterEnum
BEGIN;
CREATE TYPE "NotificationKind_new" AS ENUM ('MANUAL', 'SUBSCRIPTION_UPDATE');
ALTER TABLE "NotificationBatch" ALTER COLUMN "kind" TYPE "NotificationKind_new" USING ("kind"::text::"NotificationKind_new");
ALTER TYPE "NotificationKind" RENAME TO "NotificationKind_old";
ALTER TYPE "NotificationKind_new" RENAME TO "NotificationKind";
DROP TYPE "public"."NotificationKind_old";
COMMIT;

-- DropForeignKey
ALTER TABLE "BoostReport" DROP CONSTRAINT "BoostReport_userId_fkey";

-- DropForeignKey
ALTER TABLE "BoostReportAccount" DROP CONSTRAINT "BoostReportAccount_reportId_fkey";

-- DropForeignKey
ALTER TABLE "Delivery" DROP CONSTRAINT "Delivery_deliveryEmailId_fkey";

-- DropForeignKey
ALTER TABLE "Delivery" DROP CONSTRAINT "Delivery_orderId_fkey";

-- DropForeignKey
ALTER TABLE "Listing" DROP CONSTRAINT "Listing_sellerId_fkey";

-- DropForeignKey
ALTER TABLE "Order" DROP CONSTRAINT "Order_listingId_fkey";

-- DropForeignKey
ALTER TABLE "Order" DROP CONSTRAINT "Order_packageId_fkey";

-- DropForeignKey
ALTER TABLE "Order" DROP CONSTRAINT "Order_receiptFileId_fkey";

-- DropForeignKey
ALTER TABLE "Order" DROP CONSTRAINT "Order_userId_fkey";

-- DropForeignKey
ALTER TABLE "OrderEvent" DROP CONSTRAINT "OrderEvent_orderId_fkey";

-- AlterTable
ALTER TABLE "NotificationBatch" DROP COLUMN "orderId";

-- DropTable
DROP TABLE "BoostReport";

-- DropTable
DROP TABLE "BoostReportAccount";

-- DropTable
DROP TABLE "Counter";

-- DropTable
DROP TABLE "Delivery";

-- DropTable
DROP TABLE "DeliveryEmail";

-- DropTable
DROP TABLE "FeaturedChannel";

-- DropTable
DROP TABLE "Listing";

-- DropTable
DROP TABLE "Order";

-- DropTable
DROP TABLE "OrderEvent";

-- DropTable
DROP TABLE "Package";

-- DropEnum
DROP TYPE "ListingStatus";

-- DropEnum
DROP TYPE "OrderStatus";

-- DropEnum
DROP TYPE "OrderType";

-- DropEnum
DROP TYPE "Platform";

