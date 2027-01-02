-- CreateTable
CREATE TABLE "PrivacyConsent" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "classification" BOOLEAN NOT NULL DEFAULT false,
    "chatbot" BOOLEAN NOT NULL DEFAULT false,
    "healthScan" BOOLEAN NOT NULL DEFAULT false,
    "healthAnalysis" BOOLEAN NOT NULL DEFAULT false,
    "receipt" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PrivacyConsent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
