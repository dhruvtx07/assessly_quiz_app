ALTER TABLE `Quiz` ADD COLUMN `publishedAt` DATETIME(3) NULL;

UPDATE `Quiz`
SET `publishedAt` = `updatedAt`
WHERE `isPublished` = true AND `publishedAt` IS NULL;
