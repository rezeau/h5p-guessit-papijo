# Test Plan

## 1.9.5 release preparation verification

- All 162 automated tests pass, including composition-session regression tests
  for accented and decomposed letters, successive fields, duplicate completion
  events, deletion, and locked fields.
- All 51 manual acceptance checks passed on desktop, Samsung phone, and Samsung
  tablet, including predictive text ON and OFF. A brief interval between
  successive mobile letters is accepted.
- Lint, production build, npm audit, and diff checks pass. The production bundle
  contains no temporary keyboard diagnostic code.
- Version metadata is consistent at 1.9.5, with H5P major/minor 1.9 and Core API
  1.28 unchanged. Manual packaging and packaged-library acceptance testing remain
  pending.

## 1.9.4 refinement verification

- All 152 automated tests pass.
- Segmented Sentence history labels render the natural joined form for guessed
  and not-guessed chips in play, Summary → Continue, and saved-state
  reconstruction.
- Automated coverage confirms gameplay slash segmentation, apostrophe
  normalization, and Wordle remain unchanged.
- Manual H5P CLI smoke testing was completed for this refinement.

## 1.9.3 refinement verification

- All 151 automated tests pass, covering compact checked Sentence feedback,
  icon suppression, correct/neutral/incorrect states, existing hints, and the
  compact preserved-correct Try again lifecycle.
- Automated coverage passes for ordered guessed/not-guessed Sentence result
  history, old and new saved-state restoration, Summary → Continue, and safe
  apostrophe normalization throughout Sentence runtime and history output.
- Automated and source-level coverage verifies the wider Summary layout,
  compact centered actions, spacing below the actions, Wordle View Summary
  isolation, and the correct-cell padding refinement.
- Automated lifecycle coverage passes for conditional View Summary and Reset
  confirmations, including active selected subsets and exhausted games.
- Manual smoke testing passed in H5P CLI for Sentence feedback and result
  history, apostrophes, Summary and Continue, Wordle isolation and presentation,
  and conditional View Summary and Reset confirmations.

## 1.9.2 refinement verification

- Automated coverage passes for finite Wordle Round current/max values,
  learner-selected limits, No limit without a denominator, Reset, and the
  unchanged Sentence-mode Round display.
- Automated coverage passes for wrong Wordle input colors using current H5P
  incorrect-feedback variables and for unchanged Wordle correct, misplaced,
  result-chip, Show solution, scoring, and lifecycle behavior.
- Automated coverage passes for Sentence correct, neutral, incorrect, empty,
  case-sensitive, mixed-answer, hint-markup, accessibility, scoring,
  progressive Help, and Try again states.
- Manual H5P CLI testing passed for mixed Sentence feedback, icon suppression,
  existing hints, Help and Try again, correct-answer preservation, dark-theme
  legibility, and unchanged Wordle behavior.

## 1.9.1 refinement verification

- Automated coverage passes for Help authoring labels and localizations,
  Wordle editor visibility, stored round-limit compatibility, Sentence-mode
  round gating, Wordle View Summary's effective one-round minimum, and
  unchanged Wordle Show solution behavior.
- Manual smoke testing passed in H5P CLI, WordPress, and Moodle core H5P.
- Dark-theme input borders, misplaced-letter feedback, spacing,
  supplied-answer positioning, and summary-table text were verified in the
  H5P CLI development environment.

## 1.9.0 combined feature verification

- Automated coverage passes for Wordle result-chip rendering, accessibility,
  play order, saved reconstruction, Reset, and Summary → Continue lifecycle.
- Automated coverage passes for post-Check progressive sentence Help,
  current leftmost unresolved targeting, repeat eligibility after Try again,
  retry cleanup, focus, sentence-level assistance counting, localization, and
  unchanged Wordle Show solution behavior.
- Combined manual smoke tests passed in H5P CLI, WordPress, and Moodle core H5P.
- Manual checks covered responsive Wordle chip wrapping and status presentation;
  repeated sentence Check → Help → Try again cycles; preservation of correct
  and incorrect feedback; Reset; saved state; and Summary → Continue.

## Fixed in 1.8.2: Moodle core Continue state

### Historical Confirmed Behavior

- In Moodle core H5P, Save Content State works for normal activity
  leave-and-return behavior.
- In Moodle core H5P, View Summary → OK → Continue game resets the activity.
- The defect is present in H5P.GuessIt 1.6, 1.7, and 1.8.
- The third-party Moodle H5P plugin does not exhibit the problem.

### Diagnosis

- GuessIt's Continue game action executed `window.top.location.reload()`.
- Moodle core state persistence could not reliably complete before that
  immediate reload.
- The portable fix continues the game in place instead of reloading the host
  page.
- Host-specific persistence APIs should not be the primary solution.

### Release Status and Verification

- Fixed and tested for H5P.GuessIt 1.8.2.
- Automated Continue lifecycle regression coverage passes for configured
  sentence and Wordle modes.
- Manual verification passed in H5P CLI, WordPress, Moodle core H5P, and the
  Moodle third-party H5P plugin.
