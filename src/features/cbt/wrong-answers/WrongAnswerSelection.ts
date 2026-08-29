export function toggleWrongAnswerSelection(
  selection: readonly number[],
  questionId: number,
  checked: boolean,
  selectable: boolean,
): number[] {
  if (!selectable) return [...selection];
  if (!checked) return selection.filter((id) => id !== questionId);
  return selection.includes(questionId) ? [...selection] : [...selection, questionId];
}
