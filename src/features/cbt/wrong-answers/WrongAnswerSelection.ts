export const MAX_WRONG_ANSWER_SELECTION = 200;

export function toggleWrongAnswerSelection(
  selection: readonly number[],
  questionId: number,
  checked: boolean,
  selectable: boolean,
): number[] {
  if (!selectable) return [...selection];
  if (!checked) return selection.filter((id) => id !== questionId);
  if (selection.includes(questionId) || selection.length >= MAX_WRONG_ANSWER_SELECTION) {
    return [...selection];
  }
  return [...selection, questionId];
}
