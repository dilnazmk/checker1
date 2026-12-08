import { expect, test } from '@playwright/test';

test('teacher filters the live queue and previews review actions and attempt comparison', async ({ page, browser }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));

  await page.goto('/register');
  await page.getByLabel('Full name').fill('Review Queue Student');
  await page.getByLabel('Email', { exact: true }).fill('990001001@sdu.edu.kz');
  await page.getByLabel('Password', { exact: true }).fill('test-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: /practical assignment/i })).toBeVisible();

  const image = {
    name: 'review-work.png',
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=', 'base64'),
  };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt > 0) {
      await page.getByRole('button', { name: /check another attempt/i }).click();
    } else {
      await page.getByRole('button', { name: /new attempt/i }).click();
    }
    await page.getByLabel('Assignment / practical work title').fill('Review Queue Practical');
    await page.getByLabel('Assignment image').setInputFiles(image);
    await page.getByRole('button', { name: 'Check my assignment' }).click();
    await expect(page.getByText('Saved to your assignments.')).toBeVisible();
  }

  const teacherContext = await browser.newContext();
  const teacher = await teacherContext.newPage();
  teacher.on('pageerror', error => errors.push(error.message));
  await teacher.goto('/register');
  await teacher.getByLabel('Full name').fill('Review Queue Teacher');
  await teacher.getByLabel('Email', { exact: true }).fill('reviewqueueteacher@sdu.edu.kz');
  await teacher.getByLabel('Password', { exact: true }).fill('test-password-123');
  await teacher.getByRole('button', { name: 'Create account' }).click();
  await teacher.getByLabel('New group name').fill('Review Queue Group');
  await teacher.getByRole('button', { name: 'Create group' }).click();
  await teacher.getByRole('link', { name: /Review Queue Student/ }).click();
  await teacher.getByRole('combobox', { name: 'Student group' }).selectOption({ label: 'Review Queue Group' });
  await teacher.getByRole('button', { name: 'Save group' }).click();
  await teacher.getByRole('link', { name: 'All students' }).click();
  await teacher.getByRole('button', { name: 'Review queue', exact: true }).click();

  await teacher.getByLabel('Filter by group').selectOption({ label: 'Review Queue Group' });
  await teacher.getByLabel('Filter by assignment').selectOption({ label: 'Review Queue Practical' });
  await expect(teacher.getByText('AI draft — not yet approved')).toBeVisible();
  await teacher.getByRole('button', { name: /Review Queue Student/ }).first().click();
  await expect(teacher.getByRole('heading', { name: 'Compare attempts' })).toBeVisible();
  await expect(teacher.getByRole('button', { name: 'Attempt 1', exact: true })).toBeVisible();
  await expect(teacher.getByRole('button', { name: 'Attempt 2', exact: true })).toBeVisible();
  await expect(teacher.getByText('Original image is not available')).toBeVisible();
  await expect(teacher.getByText('Rubric criteria are not available')).toBeVisible();

  await teacher.getByLabel('Final grade').fill('88');
  await teacher.getByLabel('Teacher feedback').fill('Preview feedback for the student.');
  await teacher.getByRole('button', { name: 'Save draft' }).click();
  await expect(teacher.getByRole('status').filter({ hasText: 'not been sent to the server' })).toBeVisible();
  await teacher.getByRole('button', { name: 'Return for revision' }).click();
  await teacher.getByLabel('Filter by status').selectOption({ label: 'Returned (preview)' });
  await expect(teacher.locator('.review-queue-item')).toHaveCount(1);
  await expect(teacher.locator('.review-queue-item').first()).toContainText('Returned');

  await teacher.getByLabel('Filter by status').selectOption({ label: 'Awaiting review' });
  await teacher.getByRole('button', { name: /Review Queue Student/ }).first().click();
  await teacher.getByLabel('Final grade').fill('92');
  await teacher.getByRole('button', { name: 'Publish grade' }).click();
  await teacher.getByLabel('Filter by status').selectOption({ label: 'Graded' });
  await expect(teacher.getByText('92/100')).toBeVisible();
  await teacher.reload();
  await teacher.getByRole('button', { name: 'Review queue', exact: true }).click();
  await expect(teacher.getByText(/Preview mode:/)).toBeVisible();
  await expect(teacher.getByLabel('Filter by status')).toHaveValue('pending');
  await expect(teacher.getByText('92/100')).toHaveCount(0);

  expect(errors).toEqual([]);
  await teacherContext.close();
});
