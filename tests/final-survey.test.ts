import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finalSurveyAnswersSchema, finalSurveyRequestSchema } from '../src/features/final-survey/schema';

test('final survey requires three valid ratings and allows an optional comment', () => {
  const answers = { overall_satisfaction: 4, perceived_usefulness: 5, ease_of_use: 3 };
  assert.equal(finalSurveyAnswersSchema.parse(answers).open_comment, '');
  assert.equal(finalSurveyAnswersSchema.parse({ ...answers, open_comment: '  Mi opinión  ' }).open_comment, 'Mi opinión');
  for (const field of Object.keys(answers)) {
    for (const value of [undefined, 0, 6, 2.5, '4', null]) {
      assert.equal(finalSurveyAnswersSchema.safeParse({ ...answers, [field]: value }).success, false);
    }
  }
  assert.equal(finalSurveyAnswersSchema.safeParse({ ...answers, open_comment: 'x'.repeat(3001) }).success, false);
  assert.equal(finalSurveyAnswersSchema.safeParse({ ...answers, participant_id: 'P001' }).success, false);
  assert.equal(finalSurveyRequestSchema.safeParse({ participant_id: '../file', participant_key: 'invalid', answers }).success, false);
});
