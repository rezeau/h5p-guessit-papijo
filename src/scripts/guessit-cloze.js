const WordleUtils = require('./guessit-wordle-utils');

(function ($, GuessIt) {

  /**
   * Simple private class for keeping track of clozes.
   *
   * @class H5P.GuessIt.Cloze
   * @param {string} answer
   * @param {Object} behaviour Behavioral settings for the task from semantics
   * @param {boolean} behaviour.acceptSpellingErrors - If true, answers will also count correct if they contain small spelling errors.
   * @param {Object} l10n Localized texts
   * @param {string} l10n.solutionLabel Assistive technology label for cloze solution
   * @param {string} l10n.inputLabel Assistive technology label for cloze input
   */
  GuessIt.Cloze = function (solution, behaviour, defaultUserAnswer, wordle, l10n) {
    const self = this;
    let $input, $wrapper;
    let answers = solution.solutions;
    const canonicalAnswer = WordleUtils.normalizeCanonical(answers.join('/'));
    let answer = canonicalAnswer;
    let comparisonAnswer;
    let checkedAnswer = null;
    let inputLabel = l10n.inputLabel;

    if (wordle) {
      comparisonAnswer = WordleUtils.normalizeForComparison(canonicalAnswer);
    }
    else if (behaviour.caseSensitive !== true) {
      // Convert possible solutions into lowercase
      answer = answer.toLowerCase();
    }

    /**
     * Check if the answer is correct.
     *
     * @private
     * @param {string} answered
     */
    const correct = function (answered) {
      if (wordle) {
        return WordleUtils.normalizeForComparison(answered) === comparisonAnswer;
      }

      if (behaviour.caseSensitive !== true) {
        answered = answered.toLowerCase();
      }
      return (answered === answer);
    };

    /**
     * Check whether an incorrect, non-empty sentence answer starts with the
     * same character as the expected answer, ignoring case.
     *
     * @private
     * @param {string} answered
     * @returns {boolean}
     */
    const neutral = function (answered) {
      return answered !== '' &&
        answered.charAt(0).toLowerCase() ===
          canonicalAnswer.charAt(0).toLowerCase();
    };

    /**
     * Check if filled out.
     *
     * @param {boolean}
     */
    this.filledOut = function () {
      const answered = this.getUserAnswer();
      // Blank can be correct and is interpreted as filled out.
      return (answered !== '' || correct(answered));
    };

    /**
     * Check the cloze and mark it as wrong or correct (or partially correct, i.e.in wordle word but wrong position).
     */
    this.checkAnswer = function () {
      // Remove potentially existing markup element.
      $( '.h5p-guessit-markup', $wrapper ).remove();
      if (!wordle) {
        $wrapper.removeClass('h5p-guessit-sentence-preserved-correct');
        $wrapper.addClass(
          'h5p-guessit-sentence-feedback ' +
          'h5p-guessit-sentence-feedback-no-icon'
        );
      }
      checkedAnswer = this.getUserAnswer();
      const isCorrect = correct(checkedAnswer);
      if (isCorrect) {
        $wrapper.addClass('h5p-correct');
        $wrapper.addClass('h5p-correct-wordle');
        $input.attr('disabled', true)
          .attr('aria-label', inputLabel + '. ' + l10n.answeredCorrectly);
      }
      else {
        if (checkedAnswer) {
          this.markUp(checkedAnswer);
        }
        if (neutral(checkedAnswer)) {
          $wrapper.addClass('feedback-neutral');
          $input.attr('aria-label', inputLabel);
        }
        else {
          $wrapper.addClass('h5p-wrong');
          $input.attr('aria-label', inputLabel + '. ' + l10n.answeredIncorrectly);
        }
      }
    };

    /**
     * Mark the current entered letter as wrong or correct or misplaced.
     */
    this.checkAnswerWordle = function (letterState) {
      switch (letterState) {
        case 'correct':
          $wrapper.addClass('h5p-correct-wordle');
          $input.val(canonicalAnswer);
          $input.attr('disabled', true)
            .attr('aria-label', inputLabel + '. ' + l10n.answeredCorrectly);
          break;
        case 'wrong':
          $wrapper.addClass('h5p-wrong-wordle');
          break;
        case 'misplaced':
          $wrapper.addClass('h5p-misplaced');
      }
    };

    /**
     * Check the cloze and mark it as wrong or correct.
     */
    this.checkCorrect = function () {
      checkedAnswer = this.getUserAnswer();
      const isCorrect = correct(checkedAnswer);
      return isCorrect;
    };

    /**
     * Disables input.
     * @method disableInput
     */
    this.disableInput = function () {
      this.toggleInput(false);
    };

    /**
     * Enables input.
     * @method enableInput
     */
    this.enableInput = function () {
      this.toggleInput(true);
    };
    /**
     * Enables input.
     * @method enableInput
     */
    this.resetBlank = function () {
      $wrapper.removeClass('h5p-misplaced');
      $wrapper.removeClass('h5p-wrong-wordle');
      $wrapper.removeClass('h5p-wrong');
      $wrapper.removeClass('feedback-neutral');
      $wrapper.removeClass('h5p-guessit-sentence-feedback');
      $wrapper.removeClass('h5p-guessit-sentence-feedback-no-icon');
      $wrapper.removeClass('h5p-guessit-sentence-preserved-correct');
      $( '.h5p-guessit-markup', $wrapper ).remove();
    };

    /**
     * Restore retry-row presentation without changing correctness state.
     */
    this.resetFeedbackPresentation = function () {
      const preserveCorrect = !wordle &&
        correct(this.getUserAnswer()) &&
        $input.is(':disabled');
      $wrapper.removeClass('h5p-guessit-sentence-feedback');
      $wrapper.removeClass('h5p-guessit-sentence-feedback-no-icon');
      $wrapper.removeClass('h5p-guessit-sentence-preserved-correct');
      if (preserveCorrect) {
        $wrapper.addClass('h5p-guessit-sentence-preserved-correct');
      }
    };

    /**
     * Toggles input enable/disable
     * @method toggleInput
     * @param  {boolean}   enabled True if input should be enabled, otherwise false
     */
    this.toggleInput = function (enabled) {
      $input.attr('disabled', !enabled);
    };

    /**
     * Check whether this cell was already established as correctly placed.
     *
     * @returns {boolean}
     */
    this.isCorrectlyLocked = function () {
      return $input.is(':disabled') &&
        $wrapper.hasClass('h5p-correct-wordle');
    };

    /**
     * Clear an unevaluated word-list rejection without comparing answers.
     */
    this.resetWordListRejectedCell = function () {
      checkedAnswer = null;
      $wrapper.removeClass(
        'h5p-correct h5p-correct-wordle h5p-misplaced ' +
        'h5p-wrong h5p-wrong-wordle feedback-neutral'
      );
      $('.h5p-guessit-markup', $wrapper).remove();
      $input.val('')
        .attr('disabled', false)
        .attr('aria-label', inputLabel);
    };

    /**
     * Show the correct solution.
     */
    this.showSolution = function () {
      if (correct(this.getUserAnswer())) {
        return; // Only for the wrong ones
      }

      const solutionAnswer = wordle ? canonicalAnswer : answer;

      $('<span>', {
        'aria-hidden': true,
        'class': 'h5p-correct-answer',
        text: solutionAnswer,
        insertAfter: $wrapper
      });
      $input.attr('disabled', true);
      const ariaLabel = inputLabel + '. ' +
        l10n.solutionLabel + ' ' + solutionAnswer + '. ' +
        l10n.answeredIncorrectly;
      $input.attr('aria-label', ariaLabel);
    };

    /**
     * Mark up the incorrect studentAnswer.
     */
    this.markUp = function (studentAnswer) {
      let cleanAnswer = answer;
      let hasOnlyAscii = /^[\\u0000-\\u007f]*$/.test(answer);
      if (!hasOnlyAscii) {
        cleanAnswer = this.removeDiacritics (answer);
      }
      let cleanStudentAnswer = studentAnswer;
      hasOnlyAscii = /^[\\u0000-\\u007f]*$/.test(studentAnswer);
      if (!hasOnlyAscii) {
        cleanStudentAnswer = this.removeDiacritics (studentAnswer);
      }

      let markup = '';
      const eq = '=';
      const lw = '<';
      const gt = '>';
      let i = 0;

      // TODO offer this in the parameters?
      // List of punctuation or weird characters (other than those in the diactitics list below) to "give" to the user.
      const punctuation = "';:,.-?¿!¡ßœ";
      let minLen = Math.min(answer.length, studentAnswer.length);
      for (i = 0; i < minLen; i++) {
        let answerLetter = answer[i];
        let cleanAnswerLetter = cleanAnswer[i].toLowerCase();
        let studentLetter = studentAnswer[i];
        let cleanStudentLetter = cleanStudentAnswer[i].toLowerCase();

        if (studentLetter === answerLetter) {
          markup += eq;
        }
        else if (cleanStudentLetter === cleanAnswerLetter ) {
          markup += answerLetter;
          break;
        }
        else if (cleanStudentLetter === cleanAnswerLetter || punctuation.includes(cleanAnswer[i]) ) {
          markup += answerLetter;
          break;
        }
        else if (
          cleanStudentLetter < cleanAnswerLetter
        ) {
          markup += gt;
          break;
        }
        else {
          markup += lw;
          break;
        }
      }

      // Automatically give punctuation at end of sentence if absent.
      if (studentAnswer.length === answer.length - 1
          && cleanStudentAnswer[i] === undefined
          && punctuation.includes(cleanAnswer[i]) ) {
        markup += cleanAnswer[i];
      }

      // Place the markup line below the studentAnswer by 18px.
      let offset = $wrapper.offset();
      offset.top = 28;
      offset.left = 0;
      $('<span>', {
        'aria-hidden': true,
        'class': 'h5p-guessit-markup',
        'offset': offset,
        text: markup,
        appendTo: $wrapper
      });
      $input.attr('disabled', true);
      let ariaLabel = inputLabel + '. ' +
        l10n.solutionLabel + ' ' + answer + '. ' +
        l10n.answeredIncorrectly;

      $input.attr('aria-label', ariaLabel);
    };

    /**
     * @returns {boolean}
     */
    this.correct = function () {
      return correct(this.getUserAnswer());
    };

    /**
     * Set input element.
     *
     * @param {H5P.jQuery} $element
     * @param {function} afterCheck
     * @param {function} afterFocus
     * @param {number} clozeIndex Index of cloze
     * @param {number} totalCloze Total amount of clozes in blanks
     */
    this.setInput = function ($element, afterCheck, afterFocus, clozeIndex, totalCloze) {
      $input = $element;
      $wrapper = $element.parent();
      inputLabel = inputLabel.replace('@num', (clozeIndex + 1))
        .replace('@total', totalCloze);

      $input.attr('aria-label', inputLabel);
      // If Wordle accept only one character... or on keydown go to next input?
      if (wordle) {
        $input.attr("style", "text-transform: uppercase;");
        $input.attr('autocorrect', 'off');
        $input.attr('spellcheck', 'false');
        $input.attr('inputmode', 'text');
        $input.addClass('wordle');
      }

      $input.on('input', function (event) {
        if (event.originalEvent && event.originalEvent.isComposing) {
          return;
        }

        if (checkedAnswer !== null && checkedAnswer !== self.getUserAnswer()) {
          // The Answer has changed since last check
          checkedAnswer = null;
          $wrapper.removeClass('h5p-wrong');
          $wrapper.removeClass('feedback-neutral');
          if (wordle) {
            $wrapper.removeClass('h5p-wrong-wordle');
            $wrapper.removeClass('h5p-misplaced');
          }

          $input.attr('aria-label', inputLabel);
          if (afterFocus !== undefined) {
            afterFocus();
          }
        }

      });
    };

    /**
     * @returns {string} Cloze html
     */
    this.toString = function () {
      let result = '<span class="h5p-input-wrapper"><input type="text" class="h5p-text-input" autocomplete="off" autocapitalize="off"></span>';
      self.length = result.length;
      return result;
    };

    /**
     * @returns {string} Trimmed answer
     */
    this.getUserAnswer = function () {
      return H5P.trim($input.val());
    };

    /**
     * @returns {string} Answer
     */
    this.getUserInput = function () {
      return $input.val();
    };

    /**
     * @param {string} text New input text
     */
    this.setUserInput = function (text) {
      $input.val(text);
    };

    /**
     * Resets aria label of input field
     */
    this.resetAriaLabel = function () {
      $input.attr('aria-label', inputLabel);
    };

    this.removeDiacritics = function (str) {
    // IMPORTANT: this js file must be encoded in UTF-8 no BOM(65001)
    // If it's not, then use the unicode codes at https://web.archive.org/web/20120918093154/http://lehelk.com/2011/05/06/script-to-remove-diacritics/
      const defaultDiacriticsRemovalMap = [
        // Latin European languages diacritics
        {'base':'a', 'letters':/[àáâãäåæ]/g},
        {'base':'c', 'letters':/[ç]/g},
        {'base':'e', 'letters':/[éèêë]/g},
        {'base':'i', 'letters':/[ìíîï]/g},
        {'base':'n', 'letters':/[ñ]/g},
        {'base':'o', 'letters':/[òóôõöø]/g},
        {'base':'u', 'letters':/[ùúûü]/g},
        {'base':'y', 'letters':/[ýÿ]/g},
      ];

      let changes = defaultDiacriticsRemovalMap;
      for (let i = 0; i < changes.length; i++) {
        str = str.replace(changes[i].letters, changes[i].base);
      }

      return str;
    };

  };

})(H5P.jQuery, H5P.GuessIt);
