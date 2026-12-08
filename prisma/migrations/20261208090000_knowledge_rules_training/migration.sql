-- CreateTable
CREATE TABLE "ArticleVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "articleId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "authorId" TEXT,
    "authorName" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ArticleVersion_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "KnowledgeSupplier" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT '',
    "order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "KnowledgeRule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "value" REAL,
    "valueTo" REAL,
    "unit" TEXT,
    "source" TEXT,
    "visibility" TEXT NOT NULL DEFAULT 'public',
    "status" TEXT NOT NULL DEFAULT 'active',
    "supplierId" TEXT,
    "supplierField" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedById" TEXT,
    "updatedByName" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "KnowledgeRule_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "KnowledgeSupplier" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "KnowledgeRuleVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ruleId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "value" REAL,
    "valueTo" REAL,
    "unit" TEXT,
    "changeNote" TEXT,
    "authorId" TEXT,
    "authorName" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "KnowledgeRuleVersion_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "KnowledgeRule" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "KnowledgeRuleArticle" (
    "ruleId" TEXT NOT NULL,
    "articleId" TEXT NOT NULL,

    PRIMARY KEY ("ruleId", "articleId"),
    CONSTRAINT "KnowledgeRuleArticle_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "KnowledgeRule" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "KnowledgeRuleArticle_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Quiz" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "kind" TEXT NOT NULL,
    "topics" TEXT NOT NULL DEFAULT '[]',
    "questionCount" INTEGER NOT NULL,
    "passPercent" INTEGER NOT NULL,
    "maxAttemptsPerDay" INTEGER NOT NULL DEFAULT 2,
    "order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "QuizQuestion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "scenario" BOOLEAN NOT NULL DEFAULT false,
    "prompt" TEXT NOT NULL,
    "optionsJson" TEXT NOT NULL DEFAULT '[]',
    "correctJson" TEXT NOT NULL DEFAULT '[]',
    "answerExpr" TEXT,
    "answerUnit" TEXT,
    "tolerance" REAL NOT NULL DEFAULT 0,
    "explanation" TEXT,
    "ruleId" TEXT,
    "articleId" TEXT,
    "stepNo" INTEGER,
    "sourceHash" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "reviewReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "approvedById" TEXT,
    "approvedByName" TEXT,
    "approvedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "QuizQuestion_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "KnowledgeRule" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "QuizQuestion_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "QuizQuestionProposal" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "questionId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "contextJson" TEXT NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "proposedJson" TEXT,
    "aiModel" TEXT,
    "aiError" TEXT,
    "decidedById" TEXT,
    "decidedByName" TEXT,
    "decidedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "QuizQuestionProposal_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "QuizQuestion" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "QuizAttempt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "quizId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "attemptDay" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'app',
    "questionsJson" TEXT NOT NULL DEFAULT '[]',
    "answersJson" TEXT,
    "total" INTEGER NOT NULL DEFAULT 0,
    "correctCount" INTEGER,
    "scorePercent" INTEGER,
    "passed" BOOLEAN,
    "manualNote" TEXT,
    "recordedById" TEXT,
    "recordedByName" TEXT,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedAt" DATETIME,
    CONSTRAINT "QuizAttempt_quizId_fkey" FOREIGN KEY ("quizId") REFERENCES "Quiz" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TrainingPlan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "TrainingPlanStep" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "planId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "week" INTEGER NOT NULL,
    "day" INTEGER NOT NULL,
    "order" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "linksJson" TEXT NOT NULL DEFAULT '[]',
    "quizKey" TEXT,
    "gateQuizKeys" TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TrainingPlanStep_planId_fkey" FOREIGN KEY ("planId") REFERENCES "TrainingPlan" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TrainingEnrollment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "planId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mentorId" TEXT,
    "salon" TEXT NOT NULL DEFAULT 'PUL',
    "startDate" DATETIME NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "readyAt" DATETIME,
    "readyById" TEXT,
    "readyByName" TEXT,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TrainingEnrollment_planId_fkey" FOREIGN KEY ("planId") REFERENCES "TrainingPlan" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TrainingStepProgress" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "enrollmentId" TEXT NOT NULL,
    "stepId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'done',
    "completedAt" DATETIME NOT NULL,
    "outsideApp" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "recordedById" TEXT NOT NULL,
    "recordedByName" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TrainingStepProgress_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "TrainingEnrollment" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "TrainingStepProgress_stepId_fkey" FOREIGN KEY ("stepId") REFERENCES "TrainingPlanStep" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TrainingAssessment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "enrollmentId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "week" INTEGER,
    "performedAt" DATETIME NOT NULL,
    "result" TEXT NOT NULL,
    "score" INTEGER,
    "maxScore" INTEGER,
    "checklistJson" TEXT,
    "comment" TEXT,
    "assessorId" TEXT NOT NULL,
    "assessorName" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TrainingAssessment_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "TrainingEnrollment" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TrainingGoal" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "enrollmentId" TEXT NOT NULL,
    "milestoneDay" INTEGER NOT NULL,
    "order" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "note" TEXT,
    "decidedAt" DATETIME,
    "decidedByName" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TrainingGoal_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "TrainingEnrollment" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "KnowledgeChangeNotice" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "ruleVersion" INTEGER NOT NULL,
    "questionId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "answeredCorrect" BOOLEAN,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "doneAt" DATETIME,
    CONSTRAINT "KnowledgeChangeNotice_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "KnowledgeRule" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "KnowledgeChangeNotice_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "QuizQuestion" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ArticleVersion_articleId_createdAt_idx" ON "ArticleVersion"("articleId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeSupplier_name_key" ON "KnowledgeSupplier"("name");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeRule_key_key" ON "KnowledgeRule"("key");

-- CreateIndex
CREATE INDEX "KnowledgeRule_topic_status_idx" ON "KnowledgeRule"("topic", "status");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeRule_supplierId_supplierField_key" ON "KnowledgeRule"("supplierId", "supplierField");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeRuleVersion_ruleId_version_key" ON "KnowledgeRuleVersion"("ruleId", "version");

-- CreateIndex
CREATE INDEX "KnowledgeRuleArticle_articleId_idx" ON "KnowledgeRuleArticle"("articleId");

-- CreateIndex
CREATE UNIQUE INDEX "Quiz_key_key" ON "Quiz"("key");

-- CreateIndex
CREATE UNIQUE INDEX "QuizQuestion_key_key" ON "QuizQuestion"("key");

-- CreateIndex
CREATE INDEX "QuizQuestion_topic_status_idx" ON "QuizQuestion"("topic", "status");

-- CreateIndex
CREATE INDEX "QuizQuestion_ruleId_idx" ON "QuizQuestion"("ruleId");

-- CreateIndex
CREATE INDEX "QuizQuestion_articleId_idx" ON "QuizQuestion"("articleId");

-- CreateIndex
CREATE INDEX "QuizQuestionProposal_questionId_status_idx" ON "QuizQuestionProposal"("questionId", "status");

-- CreateIndex
CREATE INDEX "QuizAttempt_userId_quizId_attemptDay_idx" ON "QuizAttempt"("userId", "quizId", "attemptDay");

-- CreateIndex
CREATE INDEX "QuizAttempt_quizId_submittedAt_idx" ON "QuizAttempt"("quizId", "submittedAt");

-- CreateIndex
CREATE UNIQUE INDEX "TrainingPlan_key_key" ON "TrainingPlan"("key");

-- CreateIndex
CREATE INDEX "TrainingPlanStep_planId_day_order_idx" ON "TrainingPlanStep"("planId", "day", "order");

-- CreateIndex
CREATE UNIQUE INDEX "TrainingPlanStep_planId_key_key" ON "TrainingPlanStep"("planId", "key");

-- CreateIndex
CREATE INDEX "TrainingEnrollment_userId_idx" ON "TrainingEnrollment"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "TrainingEnrollment_planId_userId_key" ON "TrainingEnrollment"("planId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "TrainingStepProgress_enrollmentId_stepId_key" ON "TrainingStepProgress"("enrollmentId", "stepId");

-- CreateIndex
CREATE INDEX "TrainingAssessment_enrollmentId_kind_idx" ON "TrainingAssessment"("enrollmentId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "TrainingGoal_enrollmentId_milestoneDay_order_key" ON "TrainingGoal"("enrollmentId", "milestoneDay", "order");

-- CreateIndex
CREATE INDEX "KnowledgeChangeNotice_userId_status_idx" ON "KnowledgeChangeNotice"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeChangeNotice_userId_ruleId_ruleVersion_key" ON "KnowledgeChangeNotice"("userId", "ruleId", "ruleVersion");

