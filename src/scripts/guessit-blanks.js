/* global Set */
const WordleUtils = require('./guessit-wordle-utils');
const createWordleComposition = require('./guessit-wordle-composition');
const ContentUtils = require('./guessit-content-utils');
const QuestionSelector = require('./guessit-question-selector');
const SummaryUtils = require('./guessit-summary-utils');

const normalizeWordleQuestions = function (questions) {
  if (!Array.isArray(questions)) {
    return;
  }

  questions.forEach(function (question) {
    if (question && typeof question.sentence === 'string') {
      question.sentence = WordleUtils.normalizeCanonicalWord(question.sentence);
    }
  });
};

const getNormalizedWordleQuestionPool = function (questions) {
  if (!Array.isArray(questions)) {
    return [];
  }

  return questions.map(function (question) {
    const normalizedQuestion = JSON.parse(JSON.stringify(question));
    normalizedQuestion.sentence = WordleUtils.normalizeCanonicalWord(
      normalizedQuestion.sentence
    );
    return normalizedQuestion;
  });
};

/**
 * Selected question indices are always local to the complete pool from
 * which the active questions are drawn. For a selected word length, that
 * means indices are local to selectedLengthQuestionPool, never to the mixed
 * configuredWordleQuestionPool.
 */
const isSelectionValidForPool = function (pool, indices) {
  if (!Array.isArray(pool) ||
    !QuestionSelector.isSelectionWithinLimit(indices)) {
    return false;
  }

  const uniqueIndices = new Set(indices);
  return uniqueIndices.size === indices.length && indices.every(function (index) {
    return Number.isInteger(index) && index >= 0 && index < pool.length;
  });
};

const rebuildAcceptedWordSet = function (instance) {
  instance.acceptedWordSet = instance.wordListValidationEnabled ?
    WordleUtils.createAcceptedWordSet(instance.questionPool) :
    new Set();
};

const setCompleteQuestionPool = function (
  instance,
  questionPool,
  selectedWordLength = null
) {
  if (selectedWordLength === null) {
    instance.selectedLengthQuestionPool = [];
    instance.questionPool = questionPool;
  }
  else {
    instance.selectedLengthQuestionPool = questionPool.slice();
    // questionPool is the legacy selection-source name. In this path it is
    // deliberately group-local and aliases the complete selected-length pool.
    instance.questionPool = instance.selectedLengthQuestionPool;
  }
  instance.selectedWordLength = selectedWordLength;
  rebuildAcceptedWordSet(instance);
};

const activateSelectedWordLength = function (instance, wordLength) {
  if (!Number.isInteger(wordLength) ||
    !instance.wordLengthGroups.has(wordLength)) {
    return false;
  }

  setCompleteQuestionPool(
    instance,
    instance.wordLengthGroups.get(wordLength),
    wordLength
  );
  instance.wordLengthChoiceCompleted = true;
  instance.wordLengthChoicePending = false;
  return true;
};

const requestWordLengthChoice = function (
  instance,
  discardPreviousState = false
) {
  if (discardPreviousState) {
    instance.previousState = undefined;
  }
  instance.params.questions = [];
  instance.originalQuestions = [];
  instance.activeQuestionPool = [];
  instance.questionPool = [];
  instance.selectedLengthQuestionPool = [];
  instance.acceptedWordSet = new Set();
  instance.totalNumQuestions = 0;
  instance.selectedWordLength = null;
  instance.wordLengthChoiceCompleted = false;
  instance.wordLengthChoicePending = true;
  instance.wordLengthChoiceActivationStarted = false;
};

const activateQuestionPool = function (instance, sourceIndices) {
  const questions = [];
  const selectedSourceIndices = [];

  const addQuestion = function (question, sourceIndex) {
    if (!question || !question.sentence) {
      return;
    }

    questions.push(JSON.parse(JSON.stringify(question)));
    selectedSourceIndices.push(sourceIndex);
  };

  if (sourceIndices) {
    const selection = QuestionSelector.selectByIndices(
      instance.questionPool,
      sourceIndices
    );
    selection.items.forEach(function (question, index) {
      addQuestion(question, selection.indices[index]);
    });
  }
  else {
    for (let index = 0; index < instance.questionPool.length; index++) {
      addQuestion(instance.questionPool[index], index);
    }
  }

  if (instance.params.wordle) {
    normalizeWordleQuestions(questions);
  }

  questions.forEach(function (question, index) {
    question.ID = index;
  });

  instance.params.questions = questions;
  instance.activeQuestionPool = questions;
  instance.originalQuestions = questions;
  instance.totalNumQuestions = questions.length;
  instance.selectedItemCount = questions.length;
  instance.selectedQuestionIndices = sourceIndices ? selectedSourceIndices : null;
  instance.itemCountChoiceCompleted = true;
  instance.itemCountChoicePending = false;
};

const requestItemCountChoice = function (instance, discardPreviousState = false) {
  if (discardPreviousState) {
    instance.previousState = undefined;
  }
  instance.params.questions = [];
  instance.originalQuestions = [];
  instance.activeQuestionPool = [];
  instance.totalNumQuestions = 0;
  instance.itemCountChoicePending = true;
};

const activateAutomaticQuestionPool = function (instance) {
  const selection = QuestionSelector.selectForGame(
    instance.questionPool,
    instance.params.behaviour.sentencesOrder
  );
  activateQuestionPool(instance, selection.indices);
};

H5P.GuessIt = (function ($, Question) {
  /**
   * @constant
   * @default
   */
  const STATE_ONGOING = 'ongoing';
  const STATE_CHECKING = 'checking';
  const STATE_SHOWING_SOLUTION = 'showing-solution';
  const STATE_FINISHED = 'finished';

  const XAPI_REPORTING_VERSION_EXTENSION = 'https://h5p.org/x-api/h5p-reporting-version';
  /**
   * @typedef {Object} Params
   *  Parameters/configuration object for GuessIt
   *
   * @property {Object} Params.behaviour
   * @property {string} Params.behaviour.confirmResetDialog
   *
   * @property {Object} Params.confirmRetry
   * @property {string} Params.confirmRetry.header
   * @property {string} Params.confirmRetry.body
   * @property {string} Params.confirmRetry.cancelLabel
   * @property {string} Params.confirmRetry.confirmLabel
   *
   * @property {Object} Params.confirmCheck
   * @property {string} Params.confirmCheck.header
   * @property {string} Params.confirmCheck.body
   * @property {string} Params.confirmCheck.cancelLabel
   * @property {string} Params.confirmCheck.confirmLabel
   */

  /**
   * Initialize module.
   *
   * @class H5P.GuessIt
   * @extends H5P.Question
   * @param {Params} params
   * @param {number} id Content identification
   * @param {Object} contentData Task specific content data
   */
  function GuessIt(params, id, contentData) {
    const self = this;
    // Inheritance. User for CSS!
    Question.call(self, 'blanks', { theme: true });

    // IDs
    this.contentId = id;
    this.contentData = contentData;
    if (this.contentData !== undefined && this.contentData.previousState !== undefined) {
      this.previousState = this.contentData.previousState;
    }

    const questionPools = {
      questions: params && params.questions,
      questionsW: params && params.questionsW
    };
    const paramsWithoutQuestionPools = $.extend({}, params);
    delete paramsWithoutQuestionPools.questions;
    delete paramsWithoutQuestionPools.questionsW;

    this.params = $.extend(true, {}, {
      description: "Task description",
      questions: [
        {
          "sentence": "Papi Jo is the best!"
        }
      ],
      playMode: 'availableSentences',
      showSolutions: "Show solution",
      sentenceHelp: "Help",
      sentenceHelpDescription: "Show next missing word",
      tryAgain: "Try again",
      tryAgain2: "Try again2",
      newSentence: 'Guess another sentence',
      endGame: 'View Summary',
      checkAnswer: "Check",
      notFilledOut: "Please fill in all the blanks before checking your answer!",
      noQuestionsAvailable: "No usable words or sentences are available.",
      wordNotInList: "Sorry, this word is not in the word list.",
      notEnoughRounds: "This option won't be available before Round @round",
      answerIsCorrect: "':ans' is correct",
      answerIsWrong: "':ans' is wrong",
      answeredCorrectly: "Answered correctly",
      answeredIncorrectly: "Answered incorrectly",
      solutionLabel: "Correct answer:",
      inputLabel: "Blank input @num of @total",
      inputHasTipLabel: "Tip available",
      round: "Round @round",
      sentence: 'sentence',
      words: 'words',
      sentences: 'sentences',
      timeSpent: "Time Spent",
      tipLabel: "Tip",
      audioNotSupported: 'Your browser does not support this audio',
      scoreBarLabel: 'You got :num out of :total points',
      numWords: 'How many words do you want in your mystery sentence?',
      anyNumber: 'Any number',
      continueGame: 'Continue game',
      resetGame: 'Reset game',
      numItemsQuestion: 'How many @items do you want?',
      allItems: 'All',
      summary: 'Summary',
      sentencesGuessed: 'Sentences guessed',
      solutionsViewed: 'Solutions viewed',
      totalTimeSpent: 'Total Time Spent',
      totalRounds: 'Total Rounds',
      scoreExplanationButtonLabel: 'Show score explanation',
      scoreExplanationforAllSentences: 'Score = number of guessed sentences / number of sentences in this activity.',
      scoreExplanationforSentencesWithNumberWords: 'Score = number of guessed sentences / number of sentences containing @words words.',
      userSentenceDescriptionLabel: 'Type a sentence, phrase or word to be guessed by your friends. Words can be split with forward slashes, e.g. electr/o/cardi/o/gram',
      userWordDescriptionLabel: 'Type one word of 4 to 8 letters to be guessed by your friends. Typed lower-case letters will be automatically changed to upper-case.',
      wordLengthQuestion: 'Select the word length:',
      letter: 'letter',
      letters: 'letters',
      userSentencenumRoundsLabel: 'Minimum number of rounds before Solutions can be displayed:',
      userWordnumRoundsLabel: 'Maximum number of tries before Game is over and Solution is displayed:',
      userSentenceTipLabel: 'Type a Tip for this sentence (optional)',
      userSentenceNeverShow: 'Never Show',
      newWord: 'Guess another word',
      userWordNoLimit: 'No limit',
      word: 'Word',
      wordFound: 'Word found: ',
      wordNotFound: 'Word not found: ',
      sentenceGuessed: 'Sentence guessed: ',
      sentenceNotGuessed: 'Sentence not guessed: ',
      wordsFound: 'Words found: ',
      scoreExplanationforAllWords: 'Score = number of words found / number of words tried.',
      confirmResetGame: {
        header: 'Reset game?',
        body: 'All progress and selections will be cleared. Do you wish to continue?',
        cancelLabel: 'Cancel',
        confirmLabel: 'Reset'
      },
      behaviour: {
        enableAudio: false,
        enableNumChoice: false,
        enableItemCountChoice: false,
        enableWordLengthChoice: false,
        enableWordListValidation: false,
        enableSolutionsButton: false,
        enableEndGameButton: false,
        listGuessedSentences: false,
        listGuessedTips: false,
        numRounds: 1,
        maxTries: 6,
        caseSensitive: false,
        sentencesOrder: 'normal',
        listGuessedAudioAndTips: 'none',
        displayAudio: 'correct'
      }
    }, paramsWithoutQuestionPools);

    if (questionPools.questions !== undefined) {
      this.params.questions = questionPools.questions;
    }
    if (questionPools.questionsW !== undefined) {
      this.params.questionsW = questionPools.questionsW;
    }
    this.configuredWordleSourceList = this.params.wordle ?
      ContentUtils.toQuestionArray(this.params.questionsW).slice() :
      [];

    // Delete empty questions. Should normally not happen, but...
    // This check is needed if this GuessIt activity instance was saved with an empty item/sentence.
    // Number choice is incompatible with Wordle mode.
    if (this.params.wordle) {
      // "Convert" following 2 params from Wordle option to Sentences.
      this.params.playMode = this.params.playModeW;
      this.params.questions = this.params.questionsW;
      // Always show list of found or not found words.
      this.params.behaviour.listGuessedSentences = true;
      this.params.behaviour.enableNumChoice = false;
      this.params.behaviour.enableSolutionsButton = false;
      this.params.behaviour.enableEndGameButton = false;
    }

    this.params.questions = ContentUtils.toQuestionArray(
      this.params.questions
    );
    if (!this.params.wordle) {
      ContentUtils.normalizeSentenceQuestions(this.params.questions);
    }
    if (this.params.playMode === 'availableSentences') {
      this.params.questions = ContentUtils.getUsableQuestions(
        this.params.questions,
        this.params.wordle ? WordleUtils.isValidWordleWord : undefined
      );
    }
    this.normalizedUsableWordleQuestionPool = [];
    if (this.params.wordle &&
      this.params.playMode === 'availableSentences') {
      this.normalizedUsableWordleQuestionPool =
        getNormalizedWordleQuestionPool(this.params.questions);
      this.params.questions = this.normalizedUsableWordleQuestionPool;
    }
    this.configuredWordleQuestionPool =
      this.normalizedUsableWordleQuestionPool;

    this.configuredQuestionPool = this.params.questions;
    this.wordLengthGroups = WordleUtils.groupWordleQuestionsByLength(
      this.configuredWordleQuestionPool
    );
    this.selectedLengthQuestionPool = [];
    this.activeQuestionPool = [];
    this.wordListValidationEnabled =
      WordleUtils.isWordListValidationEnabled(this.params);
    this.itemCountChoiceEnabled = Boolean(
      this.params.behaviour.enableItemCountChoice &&
      this.params.playMode === 'availableSentences'
    );
    this.wordLengthSelectionApplies =
      WordleUtils.isWordLengthSelectionApplicable(
        this.params,
        this.itemCountChoiceEnabled
      );
    this.wordLengthChoiceEnabled = WordleUtils.isWordLengthChoiceEnabled(
      this.params,
      this.itemCountChoiceEnabled,
      this.wordLengthGroups.size
    );
    this.enableNumChoiceConfigured = Boolean(
      this.params.behaviour.enableNumChoice && !this.itemCountChoiceEnabled
    );
    this.itemCountChoicePending = false;
    this.itemCountChoiceCompleted = false;
    this.wordLengthChoicePending = false;
    this.wordLengthChoiceCompleted = false;
    this.wordLengthChoiceActivationStarted = false;
    this.selectedWordLength = null;
    this.selectedQuestionIndices = null;
    this.selectedItemCount = 0;
    this.learnerQuestion = null;
    setCompleteQuestionPool(this, this.configuredQuestionPool);

    if (this.itemCountChoiceEnabled) {
      this.params.behaviour.enableNumChoice = false;
    }

    const hasPreviousState = this.previousState !== undefined &&
      Object.keys(this.previousState).length !== 0;
    if (this.itemCountChoiceEnabled) {
      if (hasPreviousState) {
        const hasItemChoiceState = Object.prototype.hasOwnProperty.call(
          this.previousState,
          'itemCountChoiceCompleted'
        );
        if (hasItemChoiceState &&
          !this.previousState.itemCountChoiceCompleted &&
          this.questionPool.length > 1) {
          requestItemCountChoice(this);
        }
        else if (this.previousState.itemCountChoiceCompleted &&
          QuestionSelector.isSelectionWithinLimit(
            this.previousState.selectedQuestionIndices
          )) {
          activateQuestionPool(
            this,
            this.previousState.selectedQuestionIndices
          );
          if (this.params.questions.length === 0) {
            requestItemCountChoice(this, true);
          }
        }
        else if (
          this.questionPool.length > QuestionSelector.MAX_SELECTABLE_ITEMS
        ) {
          requestItemCountChoice(this, true);
        }
        else {
          // Preserve legacy or all-items state without asking for a new subset.
          activateQuestionPool(this);
        }
      }
      else if (this.questionPool.length > 1) {
        requestItemCountChoice(this);
      }
      else {
        activateQuestionPool(this);
      }
    }
    else if (this.wordLengthChoiceEnabled) {
      if (!hasPreviousState) {
        requestWordLengthChoice(this);
      }
      else {
        const hasWordLengthChoiceState =
          Object.prototype.hasOwnProperty.call(
            this.previousState,
            'wordLengthChoiceCompleted'
          );
        if (hasWordLengthChoiceState &&
          !this.previousState.wordLengthChoiceCompleted) {
          requestWordLengthChoice(this);
        }
        else if (hasWordLengthChoiceState &&
          this.previousState.wordLengthChoiceCompleted &&
          activateSelectedWordLength(
            this,
            this.previousState.selectedWordLength
          ) &&
          isSelectionValidForPool(
            this.questionPool,
            this.previousState.selectedQuestionIndices
          )) {
          activateQuestionPool(
            this,
            this.previousState.selectedQuestionIndices
          );
        }
        else {
          requestWordLengthChoice(this, true);
        }
      }
    }
    else {
      if (this.wordLengthSelectionApplies &&
        this.wordLengthGroups.size === 1) {
        const onlyLength = Array.from(this.wordLengthGroups.keys())[0];
        activateSelectedWordLength(this, onlyLength);
      }

      if (hasPreviousState && QuestionSelector.isSelectionWithinLimit(
        this.previousState.selectedQuestionIndices
      )) {
        activateQuestionPool(
          this,
          this.previousState.selectedQuestionIndices
        );
        if (this.params.questions.length === 0) {
          this.previousState = undefined;
          activateAutomaticQuestionPool(this);
        }
      }
      else {
        if (hasPreviousState &&
          this.questionPool.length > QuestionSelector.MAX_SELECTABLE_ITEMS) {
          this.previousState = undefined;
        }
        activateAutomaticQuestionPool(this);
      }
    }

    if (this.params.playMode === 'userSentence') {
      this.totalNumQuestions = 1;
      this.params.behaviour.enableSolutionsButton = false;
      this.params.behaviour.enableEndGameButton = false;
    }
    this.sentencesList = '';

    // Clozes
    this.clozes = [];
    this.numQuestionsInWords = [];
    this.sentencesFound = 0;
    this.sentencesGuessed = [];
    this.sentenceResults = [];
    this.nbSentencesGuessed = 0;
    this.wordsNotFound = [];
    // Init userAnswers
    this.userAnswers = [];

    this.currentAnswer = '';
    this.currentItemCompleted = false;
    this.incompleteAnswerWarningVisible = false;
    this.wordListRejectedState = null;
    this.totalTimeSpent = 0;
    this.totalRounds = 0;
    this.solutionsViewed = [];
    this.nbSsolutionsViewed = 0;
    this.sentenceHelpRevealed = new Set();
    // Used by enableNumChoice
    this.numWords = 0;
    this.numQuestions = 0;
    // used by XAPI
    this.success = false;
    this.totalTime = '';
    if (this.params.behaviour.enableSolutionsButton) {
      this.params.behaviour.enableEndGameButton = false;
    }
    // Init currentSentence values
    this.sentenceClozeNumber = [];

    // Keep track tabbing forward or backwards
    this.shiftPressed = false;

    this.confirmEndGameEnabled = true;

    H5P.$body.keydown(function (event) {
      if (event.keyCode === 16) {
        self.shiftPressed = true;
      }
    }).keyup(function (event) {
      if (event.keyCode === 16) {
        self.shiftPressed = false;
      }
    });
  }

  // Inheritance
  GuessIt.prototype = Object.create(Question.prototype);
  GuessIt.prototype.constructor = GuessIt;

  GuessIt.prototype.createItemCountChoice = function () {
    const self = this;
    const total = this.questionPool.length;
    const itemsLabel = this.params.wordle ? this.params.words : this.params.sentences;
    const question = this.params.numItemsQuestion.replace('@items', itemsLabel);
    const $choice = $('<div>', {
      'class': 'h5p-guessit h5p-guessit-options h5p-guessit-number-choice'
    });

    $('<div>', {
      'class': 'h5p-guessit-number-choice-title',
      'html': question
    }).appendTo($choice);

    const $optionButtons = $('<div>', {
      'class': 'h5p-guessit-optionsbuttons h5p-guessit-number-choice-options'
    }).appendTo($choice);

    QuestionSelector.getCountChoices(total).forEach(function (count) {
      const isAll = count === total;
      const label = isAll ? `${self.params.allItems} (${total})` : String(count);
      const button = H5P.Components.Button({
        label,
        ariaLabel: label,
        styleType: 'secondary',
        classes: 'h5p-guessit-number-button',
        onClick: function () {
          if (self.previousState &&
            !self.previousState.itemCountChoiceCompleted) {
            self.previousState = undefined;
          }
          if (isAll) {
            activateQuestionPool(self);
          }
          else {
            const selection = self.params.behaviour.sentencesOrder === 'normal' ?
              QuestionSelector.selectFirst(self.questionPool, count) :
              QuestionSelector.selectSubset(self.questionPool, count);
            activateQuestionPool(self, selection.indices);
          }
          self.registerDomElements();
        }
      });

      $optionButtons.append(button);
    });

    return $choice;
  };

  GuessIt.prototype.createWordLengthChoice = function () {
    const self = this;
    const headingId = `h5p-guessit-word-length-title-${this.contentId}`;
    const $choice = $('<div>', {
      'class': [
        'h5p-guessit',
        'h5p-guessit-options',
        'h5p-guessit-number-choice',
        'h5p-guessit-word-length-choice'
      ].join(' ')
    });

    $('<div>', {
      'class': 'h5p-guessit-number-choice-title',
      'id': headingId,
      'text': this.params.wordLengthQuestion
    }).appendTo($choice);

    const $optionButtons = $('<div>', {
      'aria-labelledby': headingId,
      'class': [
        'h5p-guessit-optionsbuttons',
        'h5p-guessit-number-choice-options',
        'h5p-guessit-word-length-options'
      ].join(' '),
      'role': 'group'
    }).appendTo($choice);

    Array.from(this.wordLengthGroups.keys())
      .sort(function (a, b) {
        return a - b;
      })
      .forEach(function (wordLength) {
        const wordCount = self.wordLengthGroups.get(wordLength).length;
        const letterLabel = wordLength === 1 ?
          self.params.letter :
          self.params.letters;
        const wordLabel = wordCount === 1 ?
          self.params.word :
          self.params.words;
        const label = `${wordLength} ${letterLabel} ` +
          `[${wordCount} ${wordLabel}]`;
        const button = H5P.Components.Button({
          label,
          ariaLabel: label,
          styleType: 'secondary',
          classes: 'h5p-guessit-number-button',
          onClick: function () {
            if (self.wordLengthChoiceActivationStarted) {
              return;
            }
            self.wordLengthChoiceActivationStarted = true;

            if (self.previousState &&
              !self.previousState.wordLengthChoiceCompleted) {
              self.previousState = undefined;
            }
            if (!activateSelectedWordLength(self, wordLength)) {
              self.wordLengthChoiceActivationStarted = false;
              return;
            }

            self.$wordLengthChoice.remove();
            activateAutomaticQuestionPool(self);
            // This is the established item-count lifecycle. No question DOM
            // exists while a choice is pending, and registerDomElements()
            // removes the previous title before creating the game once.
            self.registerDomElements();
            self.trigger('resize');
            setTimeout(function () {
              $('[data-content-id="' + self.contentId + '"].h5p-content')
                .find('.h5p-question-content input:enabled:first')
                .focus();
            }, 0);
          }
        });

        $optionButtons.append(button);
      });

    return $choice;
  };

  /**
   * Registers this question type's DOM elements before they are attached.
   * Called from H5P.Question.
   */

  GuessIt.prototype.registerDomElements = function (sentence) {
    let self = this;

    let $content = $(
      '[data-content-id="' + self.contentId + '"].h5p-content'
    );

    $content.addClass('h5p-guessit h5p-frame');

    /*
     * Remove a previous header when registerDomElements() is called
     * again, for example after an invalid user sentence.
     */
    $content
      .children('.h5p-guessit-title-container')
      .remove();

    // Complete header: description on left, progress on right.
    this.$titleContainer = $('<div>', {
      class: 'h5p-guessit-title-container'
    });

    // Left section.
    this.$titleWrapper = $('<div>', {
      class: 'h5p-guessit-title-wrapper'
    }).appendTo(this.$titleContainer);

    this.$taskdescription = $('<div>', {
      class: 'h5p-guessit h5p-guessit-description',
      html: this.params.description
    }).appendTo(this.$titleWrapper);

    // Right section: timer and counters will be inserted here later.
    this.$progressWrapper = $('<div>', {
      class: 'h5p-guessit-progress-wrapper'
    }).appendTo(this.$titleContainer);

    this.$titleContainer.prependTo($content);
    // Special case of userSentence mode.
    if (this.params.playMode === 'userSentence') {
      // Case guess a sentence.
      if (!self.params.wordle) {
        let label = self.params.userSentenceDescriptionLabel;
        this.$userSentenceDescription = $('<div>', {
          'class': 'h5p-guessit h5p-guessit-usersentencedescription h5p-guessit-required h5p-guessit-number-choice-title h5p-guessit-options',
          'html': label
        });
        if (this.warning) {
          this.$userSentenceDescription
            .removeClass('h5p-guessit-required')
            .addClass('h5p-guessit-warning');
        }

        this.$userTipDescription = $('<div>', {
          'class': 'h5p-guessit-usertipdescription',
          'html': self.params.userSentenceTipLabelH
        });

        self.params.behaviour.enableNumChoice = false;
        let usersentence = document.createElement('input');
        usersentence.setAttribute("type", "text");
        usersentence.setAttribute("id", "usersentence");
        usersentence.setAttribute("class", "h5p-text-input-user");
        usersentence.setAttribute("autocomplete", "off");
        usersentence.setAttribute("autocapitalize", "off");
        /*
        let usertip = document.createElement('input');
        usertip.setAttribute("type", "text");
        usertip.setAttribute("id", "usertip");
        usertip.setAttribute("class", "h5p-text-input-user");
        */
        this.$userSentenceDescription
          .appendTo(this.$taskdescription);
        this.$userSentence = $('<div>', {
          'class': 'h5p-guessit h5p-guessit-options h5p-userSentence',
          'html': usersentence
        });
        this.$userSentence.appendTo(this.$userSentenceDescription);
        usersentence.focus();

        // Validate user sentence & possibly other options...
        const $optionButtons = $('<div>', {
          'class': 'h5p-guessit-optionsbuttons',
          'html': '<div>' + this.params.userSentencenumRoundsLabel + '</div>'
        }).appendTo(this.$userSentenceDescription);

        let radios = ['2', '5', '10', '15', '20', this.params.userSentenceNeverShow];
        let i = 0;
        for (let value of radios) {
          let user = 'userId-' + i;
          $optionButtons
            .append(`<input type="radio" id = "${user}" name="rounds" value="${value}">`)
            .append(`<label for="${value}">${value}</label></div>`);
          i++;
        }
        $optionButtons.append('<br>');
        // Set the 'Never show' 'userId-5' radio button checked.
        $("input[id = 'userId-5']").prop('checked', true);

        let $tip;

        const okButton = H5P.Components.Button({
          label: 'OK',
          ariaLabel: 'OK',
          styleType: 'primary',
          icon: 'check',
          classes: 'h5p-guessit-okbutton',

          onClick: function () {
            const $userSentence = $('#usersentence').val();

            $tip = $('#usertip').val();

            if ($userSentence !== '') {
              const numRnds = $("input[name='rounds']:checked").val();

              if (!$('#userId-5').is(':checked')) {
                self.params.behaviour.enableSolutionsButton = true;
                self.params.behaviour.numRounds = numRnds;
              }
              else {
                self.params.behaviour.enableSolutionsButton = false;
              }

              self.warning = false;
              self.registerDomElements($userSentence);
            }
            else {
              // Empty the optional user tip.
              $('#usertip').val(null);

              // Empty the user sentence and restore focus.
              $('#usersentence')
                .val(null)
                .focus();

              // Display a warning when the sentence is empty or invalid.
              self.warning = true;

              // Return to registerDomElements without a sentence.
              self.registerDomElements();
            }
          }
        });

        this.$userSentenceDescription.append(okButton);
        if (sentence === undefined) {
          return;
        }
        $content.find('.h5p-guessit-usersentencedescription').remove();
        ContentUtils.setLearnerQuestion(
          self,
          sentence,
          $tip,
          true
        );
      }
      else {
        // Case guess a word.
        let label = self.params.userWordDescriptionLabel;
        this.$userSentenceDescription = $('<div>', {
          'class': 'h5p-guessit h5p-guessit-usersentencedescription h5p-guessit-required h5p-guessit-options',
          'html': label
        });
        if (this.warning) {
          this.$userSentenceDescription
            .removeClass('h5p-guessit-required')
            .addClass('h5p-guessit-warning');
        }
        let usersentence = document.createElement('input');
        // https://www.the-art-of-web.com/html/input-field-uppercase/ CHall 1 February, 2019!
        usersentence.setAttribute("type", "text");
        usersentence.setAttribute("style", "text-transform: uppercase;");
        usersentence.setAttribute("id", "usersentence");
        usersentence.setAttribute("class", "h5p-word-input-user");
        usersentence.setAttribute("autocomplete", "off");
        usersentence.setAttribute("minlength", "4");
        usersentence.setAttribute("maxlength", "8");

        this.$userSentenceDescription.appendTo(this.$taskdescription);
        this.$userSentence = $('<div>', {
          'class': 'h5p-guessit h5p-guessit-options h5p-userSentence',
          'html': usersentence
        });
        this.$userSentence.appendTo(this.$userSentenceDescription);
        usersentence.focus();

        // Validate user sentence & possibly other options...
        const $optionButtons = $('<div>', {
          'class': 'h5p-guessit-optionsbuttons',
          'html': '<div>' + this.params.userWordnumRoundsLabel + '</div>'
        }).appendTo(this.$userSentence);

        let radios = ['6', '8', '10', '12', this.params.userWordNoLimit];
        let i = 0;
        for (let value of radios) {
          let user = 'userId-' + i;
          $optionButtons
            .append(`<input type="radio" id = "${user}" name="rounds" value="${value}">`)
            .append(`<label for="${value}">${value}</label></div>`);
          i++;
        }
        $optionButtons.append('<br>');
        // Set the 'No limit' 'userId-5' radio button checked.
        $("input[id = 'userId-0']").prop('checked', true);

        const okButton = H5P.Components.Button({
          label: 'OK',
          ariaLabel: 'OK',
          styleType: 'primary',
          icon: 'check',
          classes: 'h5p-guessit-okbutton',
          onClick: function () {
            let $usersentence = ($("#usersentence").val());
            let acceptedWord = true;
            $usersentence = WordleUtils.normalizeCanonicalWord($usersentence);
            acceptedWord = WordleUtils.isValidWordleWord($usersentence);
            if ($usersentence !== '' && acceptedWord) {
              let numRnds = $("input[name='rounds']:checked").val();
              if ( !$("input[id = 'userId-5']").is(':checked') ) {
                self.params.behaviour.maxTries = numRnds;
              }
              else {
                self.params.behaviour.maxTries = 99;
              }
              self.warning = false;
              self.registerDomElements($usersentence);
            }
            else { // User sentence is empty OR wordle word not accepted.
              // Empty user sentence and reset focus on input field
              $("#usersentence").val(null);
              $("#usersentence").focus();
              // Used to display a warning icon if sentence is empty or not OK.
              self.warning = true;
              // Return to registerDomElements with null sentence.
              self.registerDomElements();
            }
          }
        });

        this.$userSentenceDescription.append(okButton);
        if (sentence === undefined) {
          return;
        }
        $content.find('.h5p-guessit-usersentencedescription').remove();
        ContentUtils.setLearnerQuestion(
          self,
          sentence,
          undefined,
          false
        );
      }
    }

    const configuredListState = ContentUtils.getConfiguredListState(
      this.params.playMode,
      this.configuredQuestionPool,
      this.itemCountChoicePending,
      this.wordLengthChoicePending
    );
    if (configuredListState === 'empty') {
      self.numQuestions = 0;
      self.setContent($('<div>', {
        'class': 'h5p-guessit-no-questions',
        'role': 'alert',
        'text': self.params.noQuestionsAvailable
      }), {});
      self.trigger('resize');
      return;
    }

    if (configuredListState === 'item-count-choice') {
      this.createItemCountChoice().appendTo(this.$taskdescription);
      self.setContent('');
      return;
    }

    if (configuredListState === 'word-length-choice') {
      this.$wordLengthChoice =
        this.createWordLengthChoice().appendTo(this.$taskdescription);
      self.setContent('');
      self.trigger('resize');
      setTimeout(function () {
        if (self.$wordLengthChoice) {
          self.$wordLengthChoice.find('button:first').focus();
        }
      }, 0);
      return;
    }

    $content = $('[data-content-id="' + self.contentId + '"].h5p-content');

    self.numQuestions = self.params.questions.length;

    // Using instructions as label for our text groups
    let labelId = 'guessitlabel';

    // Register task content area, or populate the section that H5P.Question
    // already attached while the item-count prompt was displayed.
    const $questions = self.createQuestions(labelId);
    if (this.wordListValidationEnabled) {
      this.$wordListValidationMessage = $('<div>', {
        'aria-atomic': 'true',
        'aria-live': 'polite',
        'class': 'h5p-guessit-word-list-warning',
        'hidden': true,
        'role': 'status'
      });
    }
    const $questionContent = $content.find('.h5p-question-content');
    if ($questionContent.length) {
      $questionContent.empty().append($questions);
      if (this.$wordListValidationMessage) {
        $questionContent.append(this.$wordListValidationMessage);
      }
    }
    else {
      const $contentElements = this.$wordListValidationMessage ?
        $('<div>', {
          'class': 'h5p-guessit-wordle-content'
        }).append($questions, this.$wordListValidationMessage) :
        $questions;
      self.setContent($contentElements, {
      });
    }

    // Init buttons for selecting number of words (if enabled in params.behaviour).

    if (this.params.behaviour.enableNumChoice) {

      // Put in array the number of words of all the questions
      let numWords = [];
      for (let i = 0; i < this.params.questions.length; i++) {
        numWords[i] = this.sentenceClozeNumber[i];
      }
      // https://stackoverflow.com/questions/5667888/counting-the-occurrences-frequency-of-array-elements
      let a = numWords;
      let result = { };
      for (let i = 0; i < a.length; ++i) {
        if (!result[a[i]])
          result[a[i]] = 0;
        ++result[a[i]];
      }

      let nbDifferentNums = Object.keys(result).length;
      // Do not ask user for nb words in sentences if there is no choice!
      if (nbDifferentNums > 1) {
        this.numQuestionsInWords = result;
        this.$numberWords = $('<div>', {
          'class': [
            'h5p-guessit',
            'h5p-guessit-options',
            'h5p-guessit-number-choice'
          ].join(' ')
        });

        // Heading
        $('<div>', {
          'class': 'h5p-guessit-number-choice-title',
          'html': this.params.numWords
        }).appendTo(this.$numberWords);

        // Container for the choice buttons
        let $optionButtons = $('<div>', {
          'class': [
            'h5p-guessit-optionsbuttons',
            'h5p-guessit-number-choice-options'
          ].join(' ')
        }).appendTo(this.$numberWords);

        this.$numberWords.appendTo(this.$taskdescription);
        if (nbDifferentNums > 1) {
          const wordCountChoices = ContentUtils.getWordCountChoices(
            numWords,
            self.numQuestionsInWords,
            self.params.sentence,
            self.params.sentences
          );
          // Init iteratation
          let numSentencesWithWords = [];

          // Iterate numeric word counts in ascending order.
          wordCountChoices.forEach(function (choice) {
            const item = choice.wordCount;
            const n = choice.sentenceCount;
            numSentencesWithWords[item] = n;
            const numberButton = H5P.Components.Button({
              label: choice.label,
              ariaLabel: choice.label,
              styleType: 'secondary',
              classes: 'h5p-guessit-number-button',
              onClick: function () {
                self.$numberWords.addClass('h5p-guessit-hide');
                self.numWords = item;
                self.numQuestions = numSentencesWithWords[item];
                self.initTask();
              }
            });
            numberButton.id = 'dc-number-' + item;
            numberButton.title = item;

            $optionButtons.append(numberButton);
          });
          const n = self.params.questions.length;
          const s = self.params.sentences;
          const item = self.params.anyNumber;

          const numberButton = H5P.Components.Button({
            label: item + ' [' + n + ' ' + s + ']',
            ariaLabel: item + ' [' + n + ' ' + s + ']',
            styleType: 'secondary',
            classes: 'h5p-guessit-number-button',
            onClick: function () {
              self.$numberWords.addClass('h5p-guessit-hide');
              self.params.behaviour.enableNumChoice = false;
              self.numQuestions = n;
              self.initTask();
            }
          });
          numberButton.id = 'dc-number-0';
          numberButton.title = item;
          $optionButtons.append(numberButton);

          // Hide content
          $content.find('.h5p-container').addClass('h5p-guessit h5p-guessit-hide');
        }
      }
      else {
        this.params.behaviour.enableNumChoice = false;
        self.numQuestions = self.params.questions.length;
        self.initTask();
      }
    }
    else {
      self.numQuestions = self.params.questions.length;
      self.initTask();
    }

    const showSentenceResultHistory = !self.params.wordle &&
      (self.params.behaviour.listGuessedSentences ||
        self.params.behaviour.enableEndGameButton);
    if (self.params.wordle || showSentenceResultHistory) {
      let aClass;
      if (!self.params.wordle) {
        aClass = 'h5p-guessit-listGuessedSentences';
      }
      else {
        aClass = 'h5p-guessit-listGuessedWord';
      }

      this.$divGuessedSentences = this.createHistoryContainer(
        aClass,
        this.$taskdescription
      );
      // Retrieve potentially previously saved list.
      self.setH5PUserState();
      if (self.sentencesGuessed !== '' || self.sentenceResults.length > 0) {
        let questions = this.originalQuestions;
        if (self.params.wordle) {
          self.renderWordHistory(questions);
        }
        else {
          self.renderSentenceHistory(questions);
        }
      }
    }

    // ... and buttons
    self.registerButtons();

    if (this.params.playMode === 'userSentence') {
      $content = $('[data-content-id="' + self.contentId + '"].h5p-content');
      $content.find('.h5p-userSentence').addClass('h5p-guessit h5p-guessit-hide');
      let $container = $content.children('.h5p-container');
      $('<div>', {
        'class': 'h5p-question-content',
        'html': this.$questions
      }).prependTo($container);
    }

    // Sets focus on first input when starting game.
    $(document).ready(function () {
      self.$questions.eq(self.currentSentenceId).filter(':first').find('input:enabled:first').focus();
    });

  };

  GuessIt.prototype.clearWordListValidationWarning = function () {
    if (!this.$wordListValidationMessage) {
      return;
    }

    this.$wordListValidationMessage
      .text('')
      .prop('hidden', true);
  };

  GuessIt.prototype.showIncompleteAnswerWarning = function () {
    this.setFeedback();
    this.updateFeedbackContent(this.params.notFilledOut);
    this.incompleteAnswerWarningVisible = true;
  };

  GuessIt.prototype.clearIncompleteAnswerWarning = function () {
    if (!this.incompleteAnswerWarningVisible) {
      return;
    }

    this.incompleteAnswerWarningVisible = false;
    this.updateFeedbackContent('');
  };

  GuessIt.prototype.showWordListValidationWarning = function () {
    if (this.$wordListValidationMessage) {
      this.$wordListValidationMessage
        .text(this.params.wordNotInList)
        .prop('hidden', false);
      this.trigger('resize');
    }
  };

  GuessIt.prototype.focusFirstEnabledInput = function () {
    this.$questions
      .eq(this.currentSentenceId)
      .filter(':first')
      .find('input:enabled:first')
      .focus();
  };

  GuessIt.prototype.getPreviouslyLockedWordleCells = function () {
    const currentClozes =
      this.currentSentenceClozes[this.currentSentenceId] || [];
    const lockedCells = [];

    currentClozes.forEach(function (cloze, index) {
      if (cloze.isCorrectlyLocked()) {
        lockedCells.push(index);
      }
    });

    return lockedCells;
  };

  GuessIt.prototype.enterWordListRejectedState = function () {
    const self = this;

    this.wordListRejectedState = {
      lockedCells: this.getPreviouslyLockedWordleCells()
    };
    this.showWordListValidationWarning();
    this.hideButton('check-answer');
    this.showButton('try-again');
    this.trigger('resize');

    // H5P.Question attaches shown buttons on the next event-loop tick.
    setTimeout(function () {
      self.focusButton('try-again');
    }, 20);
  };

  GuessIt.prototype.retryWordListRejectedSubmission = function () {
    if (!this.wordListRejectedState) {
      return false;
    }

    const lockedCells = new Set(
      this.wordListRejectedState.lockedCells
    );
    const currentClozes =
      this.currentSentenceClozes[this.currentSentenceId] || [];

    currentClozes.forEach(function (cloze, index) {
      if (lockedCells.has(index)) {
        return;
      }

      cloze.resetWordListRejectedCell();
    });

    this.wordListRejectedState = null;
    this.currentAnswer = '';
    this.currentWordleAnswer = '';
    this.clearWordListValidationWarning();
    this.hideButton('try-again');
    this.showButton('check-answer');
    this.resetGrowTextField();
    this.trigger('resize');
    this.focusFirstEnabledInput();
    return true;
  };

  GuessIt.prototype.validateWordListSubmission = function (word) {
    if (!this.wordListValidationEnabled) {
      this.clearWordListValidationWarning();
      return true;
    }

    if (WordleUtils.isAcceptedWord(word, this.acceptedWordSet)) {
      this.wordListRejectedState = null;
      this.clearWordListValidationWarning();
      return true;
    }

    this.enterWordListRejectedState();
    return false;
  };

  /**
   * Create all the buttons for the task
   */
  GuessIt.prototype.registerButtons = function () {
    let self = this;
    let $content = $('[data-content-id="' + self.contentId + '"].h5p-content');
    let $containerParents = $content.parents('.h5p-container');

    // select find container to attach dialogs to
    let $container;
    if ($containerParents.length !== 0) {
      // use parent highest up if any
      $container = $containerParents.last();
    }
    else if ($content.length !== 0) {
      $container = $content;
    }
    else  {
      $container = $(document.body);
    }

    // Check answer button
    self.addButton('check-answer', self.params.checkAnswer, function () {
      let $currentInputs = self.$questions
        .eq(self.currentSentenceId)
        .find('input');

      if (!self.allBlanksFilledOut()) {
        if (self.$timer === undefined) {
          self.initCounters();
        }
        self.showIncompleteAnswerWarning();
        // Sets focus on first empty blank input.
        $currentInputs.each(function () {
          if ($(this).val() === '') {
            $(this).focus();
            return false; // breaks
          }
        });

      }
      else {
        let currentAnswer = '';
        let currentWordleAnswer = '';
        $currentInputs.each(function () {
          if ($(this).val() !== '') {
            currentAnswer += $(this).val() + ' ';
            currentWordleAnswer += $(this).val();
          }
        });
        if (self.params.wordle) {
          currentWordleAnswer =
            WordleUtils.normalizeCanonicalWord(currentWordleAnswer);
        }
        if (!self.validateWordListSubmission(currentWordleAnswer)) {
          return;
        }

        if (self.$timer === undefined) {
          self.initCounters();
        }
        self.setFeedback();
        self.currentAnswer = currentAnswer;
        self.currentWordleAnswer = currentWordleAnswer;
        self.toggleButtonVisibility(STATE_CHECKING);
        self.updateFeedbackContent('');
        self.markResults();
        self.timer.stop();

        let isFinished = (self.getScore() === self.getMaxScore());
        let wordGuessed = isFinished;
        if (self.params.wordle && self.maxTriesReached()) {
          isFinished = true;
        }
        if (isFinished) {
          self.currentItemCompleted = true;
          if (!wordGuessed) {
            self.hideButton('check-answer');
            self.hideButton('try-again');
            self.nbSentencesGuessed--;
          }
          self.recordCompletedItem(wordGuessed);
          self.$questions.eq(self.currentSentenceId)
            .find('.h5p-guessit-audio-wrapper')
            .removeClass('hidden');

          self.getCurrentState();
          if (self.sentencesFound !== self.numQuestions - 1) {
            self.showButton('new-sentence');
            setTimeout(function () {
              self.focusButton();
            }, 20);
            self.showButton('end-game');
          }
          else {
            // button end-game2 does not ask for confirmation
            setTimeout(function () {
              self.focusButton();
            }, 20);
            self.showButton('end-game2');
          }
          // H5P.Question reattaches a shown button on the next event-loop tick.
          // Refresh its disabled state only after it is back in the content DOM.
          setTimeout(function () {
            self.updateEndGameButtonState();
          }, 0);

          if (self.$divGuessedSentences) {
            let currentSentence = self.params.questions[self.currentSentenceId];
            const foundSentence = self.getSentenceHistoryLabel(
              currentSentence.sentence
            );
            let $guessedSentence;
            if (self.params.wordle) {
              $guessedSentence = self.appendWordHistoryItem(
                wordGuessed,
                foundSentence
              );
            }
            else {
              $guessedSentence = self.appendSentenceHistoryItem(
                true,
                foundSentence
              );
            }

            if (self.params.playMode === 'availableSentences') {
              let showTipsAndAudio = self.params.behaviour.listGuessedAudioAndTips;
              // Add tip button before guessed sentence
              let tip = currentSentence.tip;
              if (showTipsAndAudio === 'audioAndTip' || showTipsAndAudio === 'tipOnly' && tip !== undefined) {
                self.addTip(tip, $guessedSentence);
              }

              // Add audio button before guessed sentence
              let sound = currentSentence.audio;
              if (showTipsAndAudio === 'audioAndTip' || showTipsAndAudio === 'audioOnly'  && sound !== undefined) {
                self.addAudio(sound, $guessedSentence, false);
              }
            }
          }
        }
      }
    }, true, {
      'aria-label': self.params.checkAnswer
    }, {
      icon: 'check'
    });

    // Try again button
    self.addButton(
      'try-again',
      self.params.tryAgain,
      function () {
        if (self.retryWordListRejectedSubmission()) {
          return;
        }

        self.updateFeedbackContent('');
        self.reTry();
        self.focusFirstEnabledInput();
      },
      true,
      {
        'aria-label': self.params.tryAgain
      },
      {
        styleType: 'secondary',
        icon: 'retry'
      }
    );

    // Show solution / progressive sentence Help button
    const solutionButtonLabel = self.params.wordle ?
      self.params.showSolutions : self.params.sentenceHelp;
    const solutionButtonAriaLabel = self.params.wordle ?
      self.params.showSolutions : self.params.sentenceHelpDescription;
    self.addButton(
      'show-solution',
      solutionButtonLabel,
      function () {
        if (self.params.wordle) {
          self.showCorrectAnswers(false);
        }
        else {
          self.showNextSentenceHelp();
        }
      },
      false,
      {
        'aria-label': solutionButtonAriaLabel
      },
      {
        styleType: 'secondary',
        icon: 'show-solutions'
      }
    );

    // New Sentence button
    let txtNewElement = self.params.newSentence;
    if (self.params.wordle) {
      txtNewElement = self.params.newWord;
    }
    /*
    self.addButton('new-sentence', txtNewElement, function () {
      self.newSentence();
      self.$questions.eq(self.currentSentenceId).filter(':first').find('input:enabled:first').focus();
    }, true);
    */
    self.addButton(
      'new-sentence',
      txtNewElement,
      function () {
        self.newSentence();

        self.$questions
          .eq(self.currentSentenceId)
          .filter(':first')
          .find('input:enabled:first')
          .focus();
      },
      true,
      {},
      {
        styleType: 'secondary',
        icon: 'next'
      }
    );
    this.hideButton('new-sentence');
    this.hideButton('end-game');

    // End game button
    /* todo
    let isValidState = (this.previousState !== undefined
      && Object.keys(this.previousState).length !== 0);
*/
    const endGameDialog = self.addConfirmationDialogToButton({
      enable: self.confirmEndGameEnabled,
      l10n: self.params.confirmEndGame,
      instance: self,
      $parentElement: $container
    }, function () {
      self.showFinalPage();
    });

    self.addButton(
      'end-game',
      self.params.endGame,
      function () {
        const requiredRound = SummaryUtils.getEffectiveSummaryMinimumRound(
          self.params.wordle,
          self.params.behaviour.numRounds
        );
        if (!self.allowSolution(self.params.endGame, requiredRound)) {
          return;
        }

        if (endGameDialog && !self.currentItemCompleted) {
          endGameDialog.show();
        }
        else {
          self.showFinalPage();
        }
      },
      true,
      {
        'aria-label': self.params.endGame,
        'class': 'h5p-guessit-end-game-button',
        'classes': 'h5p-guessit-end-game-button'
      },
      {
        styleType: 'secondary',
        icon: 'check'
      }
    );
    // End game button with no confirmation needed.
    self.addButton(
      'end-game2',
      self.params.endGame,
      function () {
        self.showFinalPage();
      },
      true,
      {},
      {
        styleType: 'secondary',
        icon: 'check'
      }
    );
    this.hideButton('end-game2');
    self.toggleButtonVisibility(STATE_ONGOING);

  };

  /**
   * Create the shared ordered completed-items container.
   *
   * @param {string} className Presentation class for the active mode.
   * @param {H5P.jQuery} $parent Container that owns the history during play.
   * @returns {H5P.jQuery} The completed-items container.
   */
  GuessIt.prototype.createHistoryContainer = function (className, $parent) {
    return $('<ol>', {
      'class': className + ' h5p-guessit-hide'
    }).appendTo($parent);
  };

  /**
   * Append one Wordle result to the shared, movable history list.
   *
   * Status and word remain separate visually while their combined list-item
   * text gives assistive technology an explicit result without relying on
   * colour.
   *
   * @param {boolean} wordGuessed Whether the word was found.
   * @param {string} word The completed Wordle word.
   * @returns {H5P.jQuery} The appended list item.
   */
  GuessIt.prototype.appendWordHistoryItem = function (wordGuessed, word) {
    return this.appendResultHistoryItem(
      wordGuessed,
      word,
      wordGuessed ? this.params.wordFound : this.params.wordNotFound
    );
  };

  /**
   * Append one status chip to the shared, movable result history.
   *
   * @param {boolean} itemGuessed Whether the item was guessed.
   * @param {string} label Visible completed item label.
   * @param {string} statusText Localized assistive status.
   * @returns {H5P.jQuery} The appended list item.
   */
  GuessIt.prototype.appendResultHistoryItem = function (
    itemGuessed,
    label,
    statusText
  ) {
    const statusClass = itemGuessed ? 'h5p-wordFound' : 'h5p-wordNotFound';
    const iconClass = itemGuessed ?
      'h5p-guessit-word-result-icon-correct' :
      'h5p-guessit-word-result-icon-incorrect';
    const $item = $('<li>', {
      'class': 'h5p-guessit-word-result ' + statusClass
    });

    $('<span>', {
      'aria-hidden': 'true',
      'class': 'h5p-guessit-word-result-icon ' + iconClass
    }).appendTo($item);
    $('<span>', {
      'class': 'h5p-guessit-word-result-status h5p-guessit-visually-hidden',
      'text': statusText
    }).appendTo($item);
    $('<span>', {
      'class': 'h5p-guessit-word-result-word',
      'text': label
    }).appendTo($item);

    $item.appendTo(this.$divGuessedSentences);
    this.$divGuessedSentences.removeClass('h5p-guessit-hide');
    return $item;
  };

  /**
   * Return the plain-text Sentence history label with authored segmentation
   * separators removed without injecting authored HTML.
   *
   * @param {string} sentence Configured sentence.
   * @returns {string} History label.
   */
  GuessIt.prototype.getSentenceHistoryLabel = function (sentence) {
    return sentence.replace(/\//g, '');
  };

  /**
   * Append one localized Sentence result chip.
   *
   * @param {boolean} sentenceGuessed Whether the sentence was guessed.
   * @param {string} sentence Completed sentence label.
   * @returns {H5P.jQuery} The appended list item.
   */
  GuessIt.prototype.appendSentenceHistoryItem = function (
    sentenceGuessed,
    sentence
  ) {
    return this.appendResultHistoryItem(
      sentenceGuessed,
      sentence,
      sentenceGuessed ?
        this.params.sentenceGuessed :
        this.params.sentenceNotGuessed
    );
  };

  /**
   * Recreate Wordle history from saved stable question IDs.
   *
   * @param {object[]} questions Original question pool.
   */
  GuessIt.prototype.renderWordHistory = function (questions) {
    const self = this;
    this.$divGuessedSentences.empty().addClass('h5p-guessit-hide');
    this.sentencesGuessed.forEach(function (questionId) {
      self.appendWordHistoryItem(
        self.wordsNotFound.indexOf(questionId) === -1,
        questions[questionId].sentence
      );
    });
  };

  /**
   * Recreate ordered Sentence result history from saved stable question IDs.
   *
   * @param {object[]} questions Original question pool.
   */
  GuessIt.prototype.renderSentenceHistory = function (questions) {
    const self = this;
    this.$divGuessedSentences.empty().addClass('h5p-guessit-hide');
    this.sentenceResults.forEach(function (result) {
      if (!questions[result.questionId]) {
        return;
      }
      self.appendSentenceHistoryItem(
        result.guessed,
        self.getSentenceHistoryLabel(questions[result.questionId].sentence)
      );
    });
  };

  /**
   * Find GuessIt in a string and run a handler on those GuessIt
   *
   * @param {string} question
   *   Question text containing GuessIt enclosed in asterisks.
   * @param {function} handler
   *   Replaces the GuessIt text with an input field.
   * @returns {string}
   *   The question with GuessIt replaced by the given handler.
   */
  GuessIt.prototype.handleGuessIt = function (question, handler) {
    // Go through the text and run handler on all asterisk
    let clozeEnd, clozeStart = question.indexOf('*');
    let self = this;
    while (clozeStart !== -1 && clozeEnd !== -1) {
      clozeStart++;
      clozeEnd = question.indexOf('*', clozeStart);
      if (clozeEnd === -1) {
        continue; // No end
      }
      let clozeContent = question.substring(clozeStart, clozeEnd);
      let replacer = '';
      if (clozeContent.length) {
        replacer = handler(self.parseSolution(clozeContent));
        clozeEnd++;
      }
      else {
        clozeStart += 1;
      }
      question = question.slice(0, clozeStart - 1) + replacer + question.slice(clozeEnd);
      clozeEnd -= clozeEnd - clozeStart - replacer.length;

      // Find the next cloze
      clozeStart = question.indexOf('*', clozeEnd);
    }

    return question;
  };

  /**
   * Create questitons html for DOM
   */
  GuessIt.prototype.createQuestions = function (labelId) {
    let self = this;

    let html = '';
    let clozeNumber = 0;
    this.currentSentenceClozes = [];
    this.allClozes = [];

    // Restore previous state (i.e. previsously guessed sentences).
    self.setH5PUserState();

    // Needed for random order (and numchoice)
    self.sentencesGuessed.sort();

    //https://stackoverflow.com/questions/9425009/remove-multiple-elements-from-array-in-javascript-jquery
    for (let i = self.sentencesGuessed.length - 1; i >= 0; i--) {
      self.params.questions.splice(self.sentencesGuessed[i], 1);
    }

    for (let i = 0; i < self.params.questions.length; i++) {
      this.currentSentenceClozes[i] = [];
    }

    for (let i = 0; i < self.params.questions.length; i++) {
      let sentenceClozeNumber = 0;

      // Remove extra blank spaces
      self.params.questions[i].sentence = self.params.questions[i].sentence.replace(/\s+/g, ' ').trim();

      let question = self.params.questions[i].sentence;
      // If wordle add forward slashes between each letter
      if (this.params.wordle) {
        question = WordleUtils.normalizeCanonicalWord(question);
        self.params.questions[i].sentence = question;
        question = WordleUtils.toWordleLetters(question).join('/');
      }

      // Split sentence by blank spaces and potential forward slashes.
      let patternSplit = /(?:\s|\/)+/;
      let patternReplace = /(\s|\/)/g;
      this.sentenceClozeNumber[i] = question.split(patternSplit).length;
      let replacement = '* *';
      question = '*' + question.replace(patternReplace, replacement) + '*';

      // Go through the question text and replace all the asterisks with input fields
      question = self.handleGuessIt(question, function (solution) {
        // Create new cloze
        let defaultUserAnswer = '';
        let cloze = new GuessIt.Cloze(solution, self.params.behaviour, defaultUserAnswer, self.params.wordle, {
          answeredCorrectly: self.params.answeredCorrectly,
          answeredIncorrectly: self.params.answeredIncorrectly,
          solutionLabel: self.params.solutionLabel,
          inputLabel: self.params.inputLabel,
          inputHasTipLabel: self.params.inputHasTipLabel,
          tipLabel: self.params.tipLabel
        });

        self.clozes.push(cloze);
        self.currentSentenceClozes[i].push(cloze);
        // Array used by input Arial text
        self.allClozes.push([clozeNumber, sentenceClozeNumber, self.sentenceClozeNumber[i]]);
        sentenceClozeNumber ++;
        clozeNumber ++;
        return cloze;
      });
      html += '<div class = "h5p-guessit-sentence h5p-guessit-sentence-hidden" role="group" aria-labelledby="' + labelId + '">' + question + '</div>';
    }

    self.hasClozes = clozeNumber > 0;
    this.$questions = $(html);

    this.$questions.each(function (index) {
      // Set optional tip
      let tip = self.params.questions[index].tip;
      if (!(self.params.wordle && self.params.playMode === 'userSentence')) {
        self.addTip(tip, $(this));
      }

      // Set optional audio (for sentence)
      if (self.params.playMode === 'availableSentences') {
        let sound = self.params.questions[index].audio;
        let hidden = self.params.behaviour.displayAudio === 'correct';
        self.addAudio(sound, $(this), hidden);
      }
    });

    if (self.params.wordle) {
      self.wordleComposition = createWordleComposition({
        editable: function (field) {
          return self.$questions.eq(self.currentSentenceId)
            .find('.h5p-text-input.wordle:enabled:not([readonly])').index(field) !== -1;
        },
        accepted: function () {
          self.clearIncompleteAnswerWarning();
          if (!self.wordListRejectedState) {
            self.clearWordListValidationWarning();
          }
        },
        advance: function (field) {
          const $inputs = self.$questions.eq(self.currentSentenceId)
            .find('.h5p-text-input.wordle:enabled:not([readonly])');
          const index = $inputs.index(field);
          let next = index + 1;
          while (next < $inputs.length && $inputs.eq(next).val()) {
            next++;
          }
          if (index !== -1 && next < $inputs.length) {
            $inputs.eq(next).focus();
          }
        }
      });
    }

    // Set input fields.
    this.$questions.find('input').each(function (i) {
      let n = self.allClozes[i][1];
      let t = self.allClozes[i][2];
      self.clozes[i].setInput($(this), '', function () {
      }, n, t);
      if (self.params.wordle) {
        $(this).on('compositionstart', function () {
          self.wordleComposition.start(this);
        }).on('beforeinput', function (event) {
          self.wordleComposition.beforeInput(this, event.originalEvent || event);
        });
      }
    }).on('input', function (event) {
      if (!(event.originalEvent && event.originalEvent.isComposing)) {
        self.clearIncompleteAnswerWarning();
      }

      if (self.params.wordle) {
        if (self.wordleComposition &&
          self.wordleComposition.input(this, event.originalEvent || event)) {
          return;
        }
        if (event.originalEvent && event.originalEvent.isComposing) {
          return;
        }

        if (!self.wordListRejectedState) {
          self.clearWordListValidationWarning();
        }
        let $this = $(this);
        const $inputs = self.$questions.eq(self.currentSentenceId)
          .find('.h5p-text-input.wordle:enabled:not([readonly])');
        const letter = WordleUtils.normalizeInputLetter($this.val());
        if (!letter) {
          $this.val('');
          return false;
        }

        $this.val(letter);
        let nextInput = $inputs.index($this) + 1;
        while (nextInput < $inputs.length && $inputs.eq(nextInput).val()) {
          nextInput++;
        }
        if (nextInput < $inputs.length) {
          $inputs.eq(nextInput).focus();
        }
      }
    }).on('compositionend', function () {
      if (self.params.wordle) {
        self.wordleComposition.end(this);
        $(this).trigger('input');
      }
    }).keydown(function (event) {
      let $this = $(this);

      // Needed to init timer & counter if enableNumChoice == false
      if (self.$timer === undefined) {
        self.initCounters();
      }

      // Adjust width of text input field to match value
      self.autoGrowTextField($this);

      let $inputs, isLastInput;
      let enterPressed = (event.keyCode === 13);
      let spacePressed = (event.keyCode === 32);
      let backSpacePressed = (event.keyCode === 8);
      let tabPressed = (event.keyCode === 9 && !event.shiftKey);
      let backTabPressed = event.shiftKey && event.key === 'Tab';

      // Figure out which inputs are left to answer in current sentence.
      $inputs = self.$questions.eq(self.currentSentenceId).find('.h5p-input-wrapper:not(.h5p-correct) .h5p-text-input');
      if (backTabPressed) {
        if (($inputs.index($this) > 0)) {
          $inputs.eq($inputs.index($this)).focus();
          return;
        }
      }
      // When going back to delete letters, skip over potential found/correct/disabled inputs.
      if (self.params.wordle && backSpacePressed && $inputs.index($this) !== 0) {
        if ($inputs.eq($inputs.index($this)).val() === '') {
          let i = 1;
          while ($inputs.eq($inputs.index($this) - i).is(':disabled')) {
            i++;
          }
          if (($inputs.index($this) - i >= 0)) {
            $inputs.eq($inputs.index($this) - i).val('').focus();
          }
          return;
        }
      }

      if (enterPressed || spacePressed || tabPressed) {
        isLastInput = $this.is($inputs[$inputs.length - 1]);
        if ($inputs.eq($inputs.index($this)).val() === '') {
          return false;
        }
      }

      // If Wordle: test if all blanks have been filled in to enable going to Check button!
      if (self.params.wordle && !isLastInput && (enterPressed || tabPressed)) {
        for (let i = 0; i < $inputs.length; i++) {
          if (!$inputs.eq($inputs.index($this) + i).val()) {
            break;
          }
          isLastInput = true;
        }
      }
      if ((isLastInput && !self.shiftPressed) || (enterPressed && isLastInput)) {
        // Focus first button on next tick
        setTimeout(function () {
          self.focusButton();
        }, 10);
      }

      if (enterPressed || spacePressed || tabPressed) {
        // Do not move forward if current blank is empty!
        if ($inputs.eq($inputs.index($this)).val() !== '') {
          // Find next input to focus
          $inputs.eq($inputs.index($this) + 1).focus();
        }
        else {
          return false;
        }
        return false; // Prevent form submission on enter/tab/space keys

      }
    }).on('change', function () {
      self.answered = true;
      // TODO self.triggerXAPI('interacted');
    });
    self.on('resize', function () {
      self.resetGrowTextField();
    });

    return this.$questions;

  };

  /**
   *
   */
  GuessIt.prototype.autoGrowTextField = function ($input) {
    let self = this;
    let fontSize = parseInt($input.css('font-size'), 10);
    const compactSentenceFeedback = !$input.hasClass('wordle') &&
      $input.closest(
        '.h5p-guessit-sentence-feedback, ' +
        '.h5p-guessit-sentence-preserved-correct'
      ).length > 0;
    let minEm = compactSentenceFeedback ? 0 : 3;
    let minPx = fontSize * minEm;
    let rightPadEm = 3.25;
    let rightPadPx = fontSize * rightPadEm;
    let static_min_pad = 0.5 * fontSize;

    setTimeout(function () {
      let tmp = $('<div>', {
        'text': $input.val()
      });
      tmp.css({
        'position': 'absolute',
        'white-space': 'nowrap',
        'font-size': $input.css('font-size'),
        'font-family': $input.css('font-family'),
        'padding': $input.css('padding'),
        'width': 'initial'
      });
      $input.parent().append(tmp);
      let width = tmp.width();
      let parentWidth = self.$questions.width();
      tmp.remove();
      if (width <= minPx) {
        // Apply min width
        $input.width(minPx + static_min_pad);
      }
      else if (width + rightPadPx >= parentWidth) {
        // Apply max width of parent
        $input.width(parentWidth - rightPadPx);
      }
      else {
        // Apply width that wraps input
        $input.width(width + static_min_pad);
      }
    }, 1);
  };

  /**
   * Resize all text field growth to current size.
   */
  GuessIt.prototype.resetGrowTextField = function () {
    let self = this;

    this.$questions.find('input').each(function () {
      self.autoGrowTextField($(this));
    });
  };

  /**
   * Toggle buttons dependent of state.
   *
   * Using CSS-rules to conditionally show/hide using the data-attribute [data-state]
   */
  GuessIt.prototype.toggleButtonVisibility = function (state) {

    let isFinished = (this.getScore() === this.getMaxScore());

    // The show solutions button is hidden if all answers are correct
    if (this.params.behaviour.enableSolutionsButton) {
      const sentenceHelpAvailable = !this.params.wordle &&
        this.hasUnresolvedSentenceGap() &&
        state === STATE_CHECKING;
      if ((this.params.wordle && state === STATE_CHECKING && !isFinished) ||
        sentenceHelpAvailable) {
        this.showButton('show-solution');
      }
      else {
        this.hideButton('show-solution');
      }
    }

    if ((state === STATE_CHECKING && !isFinished) || state === STATE_SHOWING_SOLUTION) {
      this.showButton('try-again');
      if (this.params.behaviour.enableEndGameButton) {
        this.showButton('end-game');
      }
    }
    else {
      this.hideButton('try-again');
      this.hideButton('end-game');
    }

    if (state === STATE_ONGOING) {
      this.showButton('check-answer');
    }
    else {
      this.hideButton('check-answer');
    }

    this.updateEndGameButtonState();

    this.trigger('resize');

  };

  /**
   * Disable View Summary until the item is complete or the round limit is reached.
   */
  GuessIt.prototype.updateEndGameButtonState = function () {
    if (!this.counter || !this.params.behaviour.enableEndGameButton) {
      return;
    }

    const itemCompleted = this.currentItemCompleted ||
      this.getScore() === this.getMaxScore();
    const requiredRound = SummaryUtils.getEffectiveSummaryMinimumRound(
      this.params.wordle,
      this.params.behaviour.numRounds
    );
    const disabled = !SummaryUtils.canViewSummary(
      this.counter.getcurrent(),
      requiredRound,
      itemCompleted
    );
    const $content = $('[data-content-id="' + this.contentId + '"].h5p-content');
    $content.find('.h5p-guessit-end-game-button')
      .prop('disabled', disabled)
      .attr('aria-disabled', String(disabled));
  };

  /**
   * Check if solution is allowed. Warn user if not
   */
  GuessIt.prototype.allowSolution = function (option, requiredRound) {
    requiredRound = requiredRound === undefined ?
      this.params.behaviour.numRounds : requiredRound;
    const itemCompleted = this.currentItemCompleted ||
      this.getScore() === this.getMaxScore();
    const isAllowed = SummaryUtils.canViewSummary(
      this.counter.getcurrent(),
      requiredRound,
      itemCompleted
    );
    if (!isAllowed) {
      let minRoundsText = option + ' : ' + this.params.notEnoughRounds
        .replace('@round', requiredRound);
      this.updateFeedbackContent(minRoundsText);
      this.read(minRoundsText);
      this.hideButton('show-solution');
      this.updateEndGameButtonState();
      return false;
    }
    return true;
  };

  /**
   * Check if all GuessIt are filled out
   *
   * @method allGuessItFilledOut
   * @return {boolean} Returns true if all GuessIt are filled out.
   */
  GuessIt.prototype.minRoundsReached = function () {
    return SummaryUtils.hasReachedMinimumRound(
      this.counter.getcurrent(),
      this.params.behaviour.numRounds
    );
  };

  /**
   * Check if max tries value reached (Wordle).
   */
  GuessIt.prototype.maxTriesReached = function () {
    return (this.counter.getcurrent() > this.params.behaviour.maxTries - 1);
  };

  /**
   * Enable incorrect words for retrying them.
   */
  GuessIt.prototype.enableInCorrectInputs = function () {
    let self = this;
    for (let i = 0; i < self.clozes.length; i++) {
      let ok = self.clozes[i].checkCorrect();
      if (!ok) {
        self.clozes[i].enableInput();
      }
    }
  };
  /**
   * When retrying guessing clean blanks of colours and markup.
   */
  GuessIt.prototype.resetBlanks = function () {
    let self = this;
    for (let i = 0; i < self.clozes.length; i++) {
      let ok = self.clozes[i].checkCorrect();
      if (!ok) {
        self.clozes[i].resetBlank();
        self.clozes[i].setUserInput('');
        self.clozes[i].resetAriaLabel();
      }
    }
  };


  /**
   * Check if all blanks are filled out
   *
   * @method allBlanksFilledOut
   * @return {boolean} Returns true if all blanks are filled out.
   */
  GuessIt.prototype.allBlanksFilledOut = function () {
    return !this.currentSentenceClozes[this.currentSentenceId].some(function (cloze) {
      return !cloze.filledOut();
    });
  };

  /**
   * Mark which answers are correct and which are wrong and disable fields if retry is off.
   */
  GuessIt.prototype.markResults = function () {
    let self = this;
    let currentSentence = this.currentSentenceClozes[this.currentSentenceId];
    if (self.params.wordle) {
      // Attribute one of 3 states to current input letter: correct, wrong or misplaced.
      const currentWord = self.params.questions[self.currentSentenceId].sentence;
      const letterStates = WordleUtils.evaluateWordleGuess(
        currentWord,
        self.currentWordleAnswer
      );

      currentSentence.forEach(function (cloze, index) {
        cloze.checkAnswerWordle(letterStates[index] || 'wrong');
      });
    }
    else {
      for (let i = 0; i < currentSentence.length; i++) {
        currentSentence[i].checkAnswer(currentSentence);
      }
    }
    this.trigger('resize');
  };

  /**
   * Removed marked results
   */
  GuessIt.prototype.removeMarkedResults = function () {
    this.$questions.find('.h5p-input-wrapper')
      .removeClass(
        'h5p-correct h5p-wrong feedback-neutral ' +
        'h5p-guessit-sentence-feedback ' +
        'h5p-guessit-sentence-feedback-no-icon ' +
        'h5p-guessit-sentence-preserved-correct'
      );
    $( '.h5p-guessit-markup').remove();
    this.$questions.find('.h5p-input-wrapper > input').attr('disabled', false);
    this.trigger('resize');
  };

  /**
   * Displays the correct answers
   */
  GuessIt.prototype.showCorrectAnswers = function () {
    let self = this;
    if (!this.allowSolution(self.params.showSolutions)) {
      return;
    }

    if (this.solutionsViewed [this.currentSentenceId] !== true) {
      this.solutionsViewed [this.currentSentenceId] = true;
      this.nbSsolutionsViewed++;
    }
    this.toggleButtonVisibility(STATE_SHOWING_SOLUTION);
    this.hideSolutions();

    for (let i = 0; i < this.clozes.length; i++) {
      this.clozes[i].showSolution();
    }
    this.trigger('resize');
  };

  /**
   * Return the leftmost unresolved sentence gap.
   *
   * Correct gaps and gaps already revealed during this checked attempt are
   * resolved.
   *
   * @returns {number} Cloze index, or -1 when every gap is resolved.
   */
  GuessIt.prototype.getNextUnresolvedSentenceGapIndex = function () {
    if (this.params.wordle) {
      return -1;
    }
    const revealedGaps = this.sentenceHelpRevealed || new Set();
    const currentClozes =
      (this.currentSentenceClozes &&
        this.currentSentenceClozes[this.currentSentenceId]) || [];
    return currentClozes.findIndex(function (cloze, index) {
      return !cloze.correct() && !revealedGaps.has(index);
    });
  };

  /**
   * Determine whether the current sentence still has a gap Help can reveal.
   *
   * @returns {boolean} Whether an unresolved gap remains.
   */
  GuessIt.prototype.hasUnresolvedSentenceGap = function () {
    return this.getNextUnresolvedSentenceGapIndex() !== -1;
  };

  /**
   * Clear per-gap assistance state for the current checked attempt.
   */
  GuessIt.prototype.resetSentenceHelpState = function () {
    this.sentenceHelpRevealed = new Set();
  };

  /**
   * Enter the post-Help feedback state used by the legacy solution action.
   */
  GuessIt.prototype.finishSentenceHelp = function () {
    const self = this;
    if (this.timer) {
      this.timer.stop();
    }
    this.toggleButtonVisibility(STATE_SHOWING_SOLUTION);
    setTimeout(function () {
      self.focusButton('try-again');
    }, 20);
  };

  /**
   * Reveal only the leftmost unresolved gap in sentence mode.
   */
  GuessIt.prototype.showNextSentenceHelp = function () {
    if (this.params.wordle ||
      !this.allowSolution(this.params.sentenceHelp)) {
      return;
    }

    const nextIndex = this.getNextUnresolvedSentenceGapIndex();
    if (nextIndex === -1) {
      this.finishSentenceHelp();
      return;
    }

    if (this.solutionsViewed[this.currentSentenceId] !== true) {
      this.solutionsViewed[this.currentSentenceId] = true;
      this.nbSsolutionsViewed++;
    }

    const currentClozes =
      (this.currentSentenceClozes &&
        this.currentSentenceClozes[this.currentSentenceId]) || [];
    currentClozes[nextIndex].showSolution();
    this.sentenceHelpRevealed.add(nextIndex);
    this.finishSentenceHelp();
    this.trigger('resize');
  };

  /**
   * Toggle input allowed for all input fields
   *
   * @method function
   * @param  {boolean} enabled True if fields should allow input, otherwise false
   */
  GuessIt.prototype.toggleAllInputs = function (enabled) {
    for (let i = 0; i < this.clozes.length; i++) {
      this.clozes[i].toggleInput(enabled);
    }
  };

  /**
   * Display the correct solution for the input boxes.
   *
   * This is invoked from CP and QS - be carefull!
   */
  GuessIt.prototype.showSolutions = function () {
    this.params.behaviour.enableSolutionsButton = true;
    this.toggleButtonVisibility(STATE_FINISHED);
    this.markResults();
    this.setFeedback();
    this.showCorrectAnswers(true);
    this.toggleAllInputs(false);
    //Hides all buttons in "show solution" mode.
    this.hideButtons();
  };

  /**
   * Re-attempt guessing current sentence.
   * @public
   */
  GuessIt.prototype.reTry = function () {
    this.wordListRejectedState = null;
    this.clearWordListValidationWarning();
    this.clearIncompleteAnswerWarning();
    this.answered = false;
    this.currentItemCompleted = false;
    this.sentenceHelpRevealed = new Set();
    this.hideSolutions();
    this.removeFeedback();
    this.enableInCorrectInputs();
    this.toggleButtonVisibility(STATE_ONGOING);
    this.done = false;
    this.timer.play();
    this.counter.increment();
    this.updateEndGameButtonState();

    // Clone sentence & feedback
    let $currentQuestion = this.$questions.eq(this.currentSentenceId);
    $currentQuestion.clone(false).addClass('cloned').removeClass('has-tip').insertBefore(this.$questions.eq(this.currentSentenceId));
    let $clonedQuestion = $('[data-content-id="' + this.contentId + '"].h5p-content .cloned');
    $clonedQuestion.find('.h5p-input-wrapper > input').attr('disabled', true);
    $clonedQuestion.find('.joubel-tip-container').addClass('hidden');
    $clonedQuestion.find('.h5p-guessit-audio-wrapper').addClass('hidden');
    this.currentSentenceClozes[this.currentSentenceId].forEach(function (cloze) {
      if (cloze.resetFeedbackPresentation) {
        cloze.resetFeedbackPresentation();
      }
    });
    this.resetBlanks();
    this.resetGrowTextField();
  };

  /**
   * Display a new sentence to be guessed.
   *
   * @param {boolean} currentItemAlreadyAccounted Whether summary entry has
   *   already added the outgoing item's time and rounds to aggregate totals.
   * @public
   */
  GuessIt.prototype.newSentence = function (currentItemAlreadyAccounted = false) {
    let self = this;
    this.sentencesFound ++;
    let $content = $('[data-content-id="' + this.contentId + '"].h5p-content');
    $content.find('.cloned').remove();
    let s = (self.params.wordle ? self.params.word : self.params.sentence) + ' ';
    // Capitalize initial letter
    s = s.charAt(0).toUpperCase() + s.slice(1);
    self.$progress.text(s + (this.sentencesFound + 1) + '/' + this.numQuestions);
    self.initTask(currentItemAlreadyAccounted);
  };

  GuessIt.prototype.initCounters = function () {
    let self = this;

    // Container for all three progress elements.
    this.$timer = $('<div>', {
      class: 'h5p-guessit-time-status',
      tabindex: -1
    });

    // Time spent.
    const $timeStatus = $('<div>', {
      class: [
        'h5p-guessit-progress',
        'h5p-theme-progress',
        'h5p-guessit-time'
      ].join(' '),
      html:
      '<span role="term">' +
        '<em class="fa fa-clock-o"></em>' +
        self.params.timeSpent +
      '</span>:' +
      '<span role="definition" class="h5p-time-spent">0:00</span>'
    }).appendTo(this.$timer);

    this.timer = new GuessIt.Timer(
      $timeStatus.find('.h5p-time-spent')
    );

    // Place the complete status block in the header.
    this.$timer.appendTo(this.$progressWrapper);

    this.timer.play();
    // Counter part.
    const counterText = self.params.round
      .replace('@round', '<span class="h5p-counter">1</span>');
    /*
    this.$counter = $('<div>', {
      class: 'counter-status',
      tabindex: -1,
      html: '<div role="term"><span role="definition">' + counterText + '</span></div>'
    });
    */
    this.$counter = $('<div>', {
      class: [
        'counter-status',
        'h5p-guessit-progress',
        'h5p-theme-progress',
        'h5p-guessit-round'
      ].join(' '),
      tabindex: -1,
      html:
    '<div role="term">' +
      '<span role="definition">' +
        counterText +
      '</span>' +
    '</div>'
    });
    const $counterStatus = $('<div>', {
      class: 'h5p-guessit-counter-status'
    }).appendTo(this.$timer);
    const maxTries = this.params.wordle && this.params.behaviour ?
      this.params.behaviour.maxTries :
      undefined;
    this.counter = new GuessIt.Counter(
      this.$counter.find('.h5p-counter'),
      maxTries
    );
    this.$counter.appendTo($counterStatus);
    this.counter.increment();
    // No point displaying sentences progress in userSentence mode OR if Wordle option is selected!
    if (this.params.playMode === 'availableSentences') {
      let s = self.params.sentence + ' ';
      if (this.params.wordle) {
        s = self.params.word + ' ';
      }
      s = s.charAt(0).toUpperCase() + s.slice(1);
      this.$progress = $('<div>', {
        class: [
          'counter-status',
          'h5p-guessit-progress',
          'h5p-theme-progress',
          'h5p-guessit-sentence-progress'
        ].join(' '),
        tabindex: -1,
        text: s + 1 + '/' + this.numQuestions
      });
      this.$progress.appendTo($counterStatus);
    }

    setTimeout(function () {
      self.trigger('resize');
    }, 0);

  };

  /**
   * Prepare and display the next eligible item.
   *
   * @param {boolean} currentItemAlreadyAccounted Whether summary entry has
   *   already added the outgoing item's time and rounds to aggregate totals.
   */
  GuessIt.prototype.initTask = function (currentItemAlreadyAccounted = false) {
    let self = this;
    this.wordListRejectedState = null;
    this.clearWordListValidationWarning();
    this.clearIncompleteAnswerWarning();
    let $content = $('[data-content-id="' + this.contentId + '"].h5p-content');
    $content.find('.h5p-container').removeClass('h5p-guessit-hide');

    if (self.timer !== undefined) {
      if (!currentItemAlreadyAccounted) {
        this.totalTimeSpent += this.timer.getTime();
        this.totalRounds += this.counter.getcurrent();
      }
      this.$timer.removeClass ('h5p-guessit-hide');
      this.timer.reset();
      this.timer.play();
      this.counter.reset();
    }

    this.hideButton('new-sentence');

    this.hideButton('end-game');
    this.answered = false;
    this.currentItemCompleted = false;
    this.sentenceHelpRevealed = new Set();
    this.clearAnswers();
    this.removeMarkedResults();
    this.toggleButtonVisibility(STATE_ONGOING);
    this.resetGrowTextField();
    this.toggleAllInputs(true);
    this.done = false;

    // Hide current sentence and mark it as "used"
    this.$questions.eq(this.currentSentenceId).addClass('h5p-guessit-sentence-hidden used');
    this.numQuestionsInWords[this.numWords] --;
    let acceptedQuestions = [];
    let i;
    if (this.params.behaviour.enableNumChoice) {
      for (i = 0; i < this.params.questions.length; i++) {
        if (this.sentenceClozeNumber[i] === this.numWords && !this.$questions.eq(i).hasClass('used')) {
          acceptedQuestions[i] = i;
        }
      }
    }
    else {
      for (i = 0; i < this.numQuestions; i++) {
        if (!this.$questions.eq(i).hasClass('used')) {
          acceptedQuestions[i] = i;
        }
      }
    }

    // https://alligator.io/js/filter-array-method/
    acceptedQuestions = acceptedQuestions.filter(function (number) {
      return number !== null;
    });
    if (this.params.playMode === 'userSentence') {
      acceptedQuestions = [0];
    }
    if (this.params.behaviour.sentencesOrder === 'normal') {
      this.currentSentenceId = acceptedQuestions[0];
    }
    else {
      // https://www.w3resource.com/javascript-exercises/javascript-array-exercise-35.php
      // Note ~~ equivalent of Math.floor See http://rocha.la/JavaScript-bitwise-operators-in-practice
      this.currentSentenceId = acceptedQuestions[~~(Math.random() * acceptedQuestions.length)];
    }
    this.$questions.eq(this.currentSentenceId).removeClass('h5p-guessit-sentence-hidden');

    if (this.params.playMode === 'userSentence') {
      this.currentSentenceId = 0;
      this.$questions.eq(this.currentSentenceId).removeClass('h5p-guessit-sentence-hidden');
    }

  };

  /**
   * Record the stable original-pool ID of the completed active question.
   *
   * @param {boolean} wordGuessed Whether a Wordle word was found.
   * @returns {number} Stable question ID used by history and xAPI reporting.
   */
  GuessIt.prototype.recordCompletedItem = function (wordGuessed) {
    const questionId = this.params.questions[this.currentSentenceId].ID;
    this.sentencesGuessed.push(questionId);
    this.nbSentencesGuessed++;
    if (this.params.wordle && !wordGuessed) {
      this.wordsNotFound.push(questionId);
    }
    else if (!this.params.wordle) {
      this.sentenceResults = this.sentenceResults || [];
      const alreadyRecorded = this.sentenceResults.some(function (result) {
        return result.questionId === questionId;
      });
      if (!alreadyRecorded) {
        this.sentenceResults.push({
          questionId: questionId,
          guessed: true
        });
      }
    }
    return questionId;
  };

  /**
   * Record one ordered Sentence outcome without changing score/xAPI fields.
   *
   * @param {boolean} guessed Whether the sentence was guessed.
   * @param {number} [questionId] Stable original-pool question ID.
   * @returns {boolean} Whether a result was added.
   */
  GuessIt.prototype.recordSentenceResult = function (guessed, questionId) {
    if (this.params.wordle) {
      return false;
    }
    this.sentenceResults = this.sentenceResults || [];
    questionId = questionId === undefined ?
      this.params.questions[this.currentSentenceId].ID :
      questionId;
    const alreadyRecorded = this.sentenceResults.some(function (result) {
      return result.questionId === questionId;
    });
    if (alreadyRecorded) {
      return false;
    }
    this.sentenceResults.push({
      questionId: questionId,
      guessed: guessed
    });
    return true;
  };

  /**
   * Check whether the current selected game contains another playable item.
   *
   * The current item counts as consumed when Summary opens. Previously
   * consumed items are identified by the same `used` class that drives the
   * next-item lifecycle.
   *
   * @returns {boolean} Whether another active item remains after the current.
   */
  GuessIt.prototype.hasRemainingItemsToPlay = function () {
    let consumedQuestions = 1;
    for (let i = 0; i < this.params.questions.length; i++) {
      if (this.$questions.eq(i).hasClass('used')) {
        consumedQuestions++;
      }
    }

    return consumedQuestions < this.params.questions.length;
  };

  GuessIt.prototype.showFinalPage = function () {
    let self = this;
    const abandonedSentenceRecorded = !this.params.wordle &&
      !this.currentItemCompleted &&
      this.recordSentenceResult(false);
    if (abandonedSentenceRecorded && this.$divGuessedSentences) {
      const currentSentence = this.params.questions[this.currentSentenceId];
      this.appendSentenceHistoryItem(
        false,
        this.getSentenceHistoryLabel(currentSentence.sentence)
      );
    }
    this.hideButton('end-game');
    this.hideButton('try-again');
    let $content = $('[data-content-id="' + self.contentId + '"].h5p-content');

    this.hadNoFrameBeforeSummary = $content.hasClass('h5p-no-frame');

    // Needed to display 'h5p-guessit-summary-screen' centered!
    $content.removeClass('h5p-no-frame');

    // Remove all these now useless elements from DOM.
    $content = $('[data-content-id="' + self.contentId + '"].h5p-content');

    $(
      '.h5p-no-frame, ' +
      '.h5p-guessit-title-container, ' +
      '.h5p-guessit-description, ' +
      '.h5p-question-introduction, ' +
      '.h5p-question-content, ' +
      '.h5p-question-scorebar, ' +
      '.h5p-question-feedback',
      $content
    ).hide();
    this.totalRounds += this.counter.getcurrent();

    // Calculate and nicely format total time spent.
    this.totalTimeSpent += this.timer.getTime();
    this.timer.stop();
    let time = this.totalTimeSpent / 1000;
    // https://stackoverflow.com/questions/3733227/javascript-seconds-to-minutes-and-seconds#3733257
    function fancyTimeFormat(time) {
      // Hours, minutes and seconds
      let hrs = ~~(time / 3600);
      let mins = ~~((time % 3600) / 60);
      let secs = ~~time % 60;
      let ret = "";
      // Using international SI abreviations.
      const $hour = 'h';
      const $minute = 'min';
      const $second = 's';
      if (hrs > 0) {
        ret += "" + hrs + $hour + (mins < 10 ? "0" : "");
      }
      ret += "" + mins + ' ' + $minute + ' ' + (secs < 10 ? "0" : "");
      ret += "" + secs + ' ' + $second;
      return ret;
    }
    this.totalTime = fancyTimeFormat(time);

    const hasRemainingItemsToPlay = this.hasRemainingItemsToPlay();
    let actualScore;
    let maxScore;
    let explainScore;

    actualScore = this.nbSentencesGuessed;
    if (!this.params.wordle) {
      if (!this.params.behaviour.enableNumChoice) {
        maxScore = this.totalNumQuestions;
        explainScore = this.params.scoreExplanationforAllSentences;
      }
      else {
        maxScore = this.numQuestions;
        explainScore = this.params.scoreExplanationforSentencesWithNumberWords
          .replace('@words', this.numWords);
      }
    }
    else {
      maxScore = this.nbSentencesGuessed + this.wordsNotFound.length;
      explainScore = this.params.scoreExplanationforAllWords;
    }

    this.success = actualScore === maxScore;
    this.actualScore = actualScore;
    this.maxScore = maxScore;
    // We only trigger XAPI at the end of the activity
    self.triggerAnswered();
    this.hideButton('end-game2');
    this.hideButton('new-sentence');
    let txtGuessed = this.params.sentencesGuessed;
    if (this.params.wordle) {
      txtGuessed = this.params.wordsFound;
    }
    let $outof = '<td class="h5p-guessit-summary-table-row-category">' + txtGuessed + '</td>'
      + '<td class="h5p-guessit-summary-table-row-symbol h5p-guessit-check">&nbsp;</td>'
      + '<td class="h5p-guessit-summary-table-row-score">'
      + this.nbSentencesGuessed
      + '&nbsp;<span class="h5p-guessit-summary-table-row-score-divider">/</span>&nbsp;'
      + maxScore + '</td></tr>';
    if (this.params.playMode === 'userSentence') {
      $outof = '';
    }
    let text = '<div class="h5p-guessit-summary-header">'
      + this.params.summary + '</div>'
      + '<table class="h5p-guessit-summary-table">'
      + $outof
      + '<tr><td class="h5p-guessit-summary-table-row-category">' + this.params.totalRounds + '</td>'
      + '<td class="h5p-guessit-summary-table-row-symbol"></td>'
      + '<td class="h5p-guessit-summary-table-row-score">' + this.totalRounds + '</td></tr>';
    if (!this.params.wordle) {
      text  += '<tr><td class="h5p-guessit-summary-table-row-category">' + this.params.solutionsViewed + '</td>'
        + '<td class="h5p-guessit-summary-table-row-symbol"></td>'
        + '<td class="h5p-guessit-summary-table-row-score">' + this.nbSsolutionsViewed + '</td></tr>';
    }

    text += '<tr><td colspan="3" class="h5p-guessit-summary-table-row-category">'
      + this.params.totalTimeSpent + ' :<span style = "float: right;">&nbsp;' + this.totalTime +  '</span></td>'
      + '<td class="">' + '</td>'
      + '<td class="">' + '</td></tr>'
      + '</table>';

    $content = $('[data-content-id="' + self.contentId + '"] .h5p-container');

    let $feedback = $('<div>', {
      'class': 'h5p-guessit-summary-screen',
      'html': text
    }).appendTo($content);

    if (this.$divGuessedSentences) {
      this.$divGuessedSentences.prependTo($feedback);
    }

    const $summaryFeedbackContainer = $('<div class="h5p-guessit feedback-container"/>')
      .appendTo($feedback);
    if (this.params.playMode === 'availableSentences') {
      let scoreBarLabel = this.params.scoreBarLabel.replace('@score', actualScore).replace('@total', maxScore);
      let scoreBar = H5P.JoubelUI.createScoreBar(maxScore, scoreBarLabel, explainScore, this.params.scoreExplanationButtonLabel);
      scoreBar.setMaxScore(maxScore);
      scoreBar.setScore(actualScore);
      scoreBar.appendTo($summaryFeedbackContainer);
    }
    this.trigger('resize');

    // Reset all user state elements.
    if (!hasRemainingItemsToPlay) {
      //this.sentencesList = '';
      this.sentencesGuessed.length = 0;
      if (this.sentenceResults) {
        this.sentenceResults.length = 0;
      }
      this.wordsNotFound.length = 0;
      this.nbSentencesGuessed = 0;
      this.totalRounds = 0;
      this.nbSsolutionsViewed = 0;
      this.totalTimeSpent = 0;
      self.getCurrentState();
    }

    const summaryActions = SummaryUtils.getSummaryActions({
      enableNumChoice: this.enableNumChoiceConfigured,
      hasRemainingQuestions: hasRemainingItemsToPlay,
      wordle: this.params.wordle
    });
    let $summaryActions;
    if (summaryActions.continueGame || summaryActions.resetGame) {
      $summaryActions = $('<div>', {
        class: 'h5p-guessit-summary-actions'
      }).appendTo($summaryFeedbackContainer);
    }
    let focusTarget;

    if (summaryActions.continueGame) {
      const continueButton = H5P.Components.Button({
        label: self.params.continueGame,
        ariaLabel: self.params.continueGame,
        styleType: 'primary',
        icon: 'next',
        classes: 'h5p-guessit-continue-button',
        onClick: function () {
          self.continueTask();
        }
      });
      continueButton.title = self.params.continueGame;
      $summaryActions.append(continueButton);
      focusTarget = continueButton;
    }

    if (summaryActions.resetGame) {
      const resetButton = H5P.Components.Button({
        label: self.params.resetGame,
        ariaLabel: self.params.resetGame,
        styleType: 'secondary',
        icon: 'retry',
        classes: 'h5p-guessit-reset-button'
      });
      if (hasRemainingItemsToPlay && !this.resetGameDialog) {
        this.resetGameDialog = self.addConfirmationDialogToButton({
          enable: true,
          instance: self,
          l10n: self.params.confirmResetGame,
          $parentElement: $content
        }, function () {
          self.resetTask();
        });
      }
      resetButton.addEventListener('click', function () {
        if (hasRemainingItemsToPlay) {
          self.resetGameDialog.show(resetButton.offsetTop);
        }
        else {
          self.resetTask();
        }
      });
      resetButton.title = self.params.resetGame;
      $summaryActions.append(resetButton);
      focusTarget = focusTarget || resetButton;
    }

    if (focusTarget) {
      focusTarget.focus();
    }
  };

  /**
   * Continue an unfinished game from the summary without reloading the host.
   * @public
   */
  GuessIt.prototype.continueTask = function () {
    const self = this;
    const $content = $('[data-content-id="' + this.contentId + '"].h5p-content');

    this.wordListRejectedState = null;
    this.clearWordListValidationWarning();
    this.clearIncompleteAnswerWarning();

    if (this.$divGuessedSentences && this.$taskdescription) {
      this.$divGuessedSentences.appendTo(this.$taskdescription);
    }

    $content.find('.h5p-guessit-summary-screen').remove();
    $content.find('.cloned').remove();
    $content.find(
      '.h5p-guessit-title-container, ' +
      '.h5p-guessit-description, ' +
      '.h5p-question-introduction, ' +
      '.h5p-question-content, ' +
      '.h5p-question-feedback'
    ).show();
    if (this.hadNoFrameBeforeSummary) {
      $content.addClass('h5p-no-frame');
    }

    this.hideSolutions();
    this.removeFeedback();
    this.success = false;
    this.newSentence(true);

    setTimeout(function () {
      self.$questions
        .eq(self.currentSentenceId)
        .filter(':first')
        .find('input:enabled:first')
        .focus();
      self.trigger('resize');
    }, 0);
  };

  /**
   * Reset the complete game, including learner choices and saved progress.
   * @public
   */
  GuessIt.prototype.resetTask = function () {
    const $content = $('[data-content-id="' + this.contentId + '"].h5p-content');

    this.wordListRejectedState = null;
    this.clearWordListValidationWarning();
    this.clearIncompleteAnswerWarning();
    if (this.timer) {
      this.timer.stop();
    }

    this.previousState = undefined;
    this.sentencesList = '';
    this.sentencesFound = 0;
    this.sentencesGuessed = [];
    this.sentenceResults = [];
    this.wordsNotFound = [];
    this.nbSentencesGuessed = 0;
    this.userAnswers = [];
    this.currentAnswer = '';
    this.currentWordleAnswer = '';
    this.currentItemCompleted = false;
    this.totalTimeSpent = 0;
    this.totalRounds = 0;
    this.solutionsViewed = [];
    this.nbSsolutionsViewed = 0;
    this.sentenceHelpRevealed = new Set();
    this.numWords = 0;
    this.numQuestions = 0;
    this.success = false;
    this.totalTime = '';
    this.answered = false;
    this.done = false;
    this.clozes = [];
    this.numQuestionsInWords = [];
    this.sentenceClozeNumber = [];
    this.selectedQuestionIndices = null;
    this.selectedItemCount = 0;
    this.learnerQuestion = null;
    this.itemCountChoiceCompleted = false;
    this.itemCountChoicePending = false;
    this.wordLengthChoiceCompleted = false;
    this.wordLengthChoicePending = false;
    this.wordLengthChoiceActivationStarted = false;
    this.selectedWordLength = null;
    this.selectedLengthQuestionPool = [];
    this.activeQuestionPool = [];
    this.$wordLengthChoice = undefined;
    this.params.behaviour.enableNumChoice = this.enableNumChoiceConfigured;
    delete this.currentSentenceId;

    this.timer = undefined;
    this.counter = undefined;
    this.$timer = undefined;
    this.$counter = undefined;
    this.$progress = undefined;
    this.$divGuessedSentences = undefined;

    setCompleteQuestionPool(this, this.configuredQuestionPool);
    if (this.itemCountChoiceEnabled &&
      this.configuredQuestionPool.length > 1) {
      this.params.questions = [];
      this.originalQuestions = [];
      this.activeQuestionPool = [];
      this.totalNumQuestions = 0;
      this.itemCountChoicePending = true;
    }
    else if (this.wordLengthChoiceEnabled) {
      requestWordLengthChoice(this);
    }
    else {
      if (this.wordLengthSelectionApplies &&
        this.wordLengthGroups.size === 1) {
        const onlyLength = Array.from(this.wordLengthGroups.keys())[0];
        activateSelectedWordLength(this, onlyLength);
      }
      activateAutomaticQuestionPool(this);
    }

    $content.find('.h5p-guessit-summary-screen').remove();
    $content.find('.cloned').remove();
    $content.find('.h5p-question-content').empty();
    $content.find(
      '.h5p-question-introduction, ' +
      '.h5p-question-content, ' +
      '.h5p-question-feedback'
    ).show();
    if (this.hadNoFrameBeforeSummary) {
      $content.addClass('h5p-no-frame');
    }

    this.removeFeedback();
    this.registerDomElements();
    this.trigger('resize');
  };

  /**
   * Hides all buttons.
   * @public
   */
  GuessIt.prototype.hideButtons = function () {
    this.toggleButtonVisibility(STATE_FINISHED);
  };

  /**
   * Trigger xAPI answered event
   */
  GuessIt.prototype.triggerAnswered = function () {
    this.answered = true;
    let xAPIEvent = this.createXAPIEventTemplate('answered');
    this.addQuestionToXAPI(xAPIEvent);
    this.addResponseToXAPI(xAPIEvent);
    this.trigger(xAPIEvent);
  };

  /**
   * Get xAPI data.
   * Contract used by report rendering engine.
   *
   * @see contract at {@link https://h5p.org/documentation/developers/contracts#guides-header-6}
   */
  GuessIt.prototype.getXAPIData = function () {
    let xAPIEvent = this.createXAPIEventTemplate('answered');
    this.addQuestionToXAPI(xAPIEvent);
    this.addResponseToXAPI(xAPIEvent);
    return {
      statement: xAPIEvent.data.statement
    };
  };

  /**
   * Generate xAPI object definition used in xAPI statements.
   * @return {Object}
   */
  GuessIt.prototype.getxAPIDefinition = function () {
    let definition = {};
    if (!this.params.wordle) {
      definition.description = {
        'en-US': this.params.sentencesGuessed
      };
    }
    else {
      definition.description = {
        'en-US': this.params.wordsFound
      };
    }
    definition.type = 'http://adlnet.gov/expapi/activities/cmi.interaction';
    definition.interactionType = 'long-fill-in';
    return definition;
  };

  /**
   * Add the question itselt to the definition part of an xAPIEvent
   */
  GuessIt.prototype.addQuestionToXAPI = function (xAPIEvent) {
    let definition = xAPIEvent.getVerifiedStatementValue(['object', 'definition']);
    $.extend(true, definition, this.getxAPIDefinition());

    // Set reporting module version if alternative extension is used
    if (this.hasAlternatives) {
      const context = xAPIEvent.getVerifiedStatementValue(['context']);
      context.extensions = context.extensions || {};
      context.extensions[XAPI_REPORTING_VERSION_EXTENSION] = '1.1.0';
    }
  };


  /**
   * Parse the solution text (text between the asterisks)
   *
   * @param {string} solutionText
   * @returns {object} with the following properties
   *  - solutions: array of solution words JR in guessIt, this array consists of one word only.
   */
  GuessIt.prototype.parseSolution = function (solutionText) {
    return {
      solutions: solutionText.split()
    };
  };
  /**
   * Add the response part to an xAPI event
   *
   * @param {H5P.XAPIEvent} xAPIEvent
   *  The xAPI event we will add a response to
   * change last param to this.isPassed() TODO!
   */
  GuessIt.prototype.addResponseToXAPI = function (xAPIEvent) {
    xAPIEvent.setScoredResult(this.actualScore, this.maxScore, this,
      true, this.success);
    xAPIEvent.data.statement.result.response = this.getxAPIResponse(this.originalQuestions);
  };

  /**
   * Generate xAPI user response, used in xAPI statements.
   * @return {string} User answers separated by the "[,]" pattern
   */
  GuessIt.prototype.getxAPIResponse = function (questions) {
    let self = this;
    let guessedSentences = '';
    // TODO add tried sentences? + add timespent & nb turns & solutions asked for each or all???
    this.sentencesGuessed.forEach(function (item) {
      let foundSentence = questions[item].sentence;
      if (self.params.wordle) {
        let i = self.wordsNotFound.indexOf(item);
        let wordGuessed = true;
        if (i !== -1) {
          wordGuessed = false;
        }
        if (wordGuessed) {
          foundSentence = self.params.wordFound + foundSentence;
        }
        else {
          foundSentence = self.params.wordNotFound + foundSentence;
        }
      }
      guessedSentences += (!guessedSentences ? '' : '\n') + foundSentence;
    });
    guessedSentences += '\n------------------------\n'
      + this.params.totalRounds + ' : ' + this.totalRounds + '\n'
      + this.params.solutionsViewed + ' : ' + this.nbSsolutionsViewed;
    return guessedSentences;
  };

  /**
   * Hide solutions. (/try again)
   */
  GuessIt.prototype.hideSolutions = function () {
    // Clean solution from quiz
    this.$questions.find('.h5p-correct-answer').remove();
  };

  /**
   * Get maximum number of correct answers.
   *
   * @returns {Number} Max points
   */
  GuessIt.prototype.getMaxScore = function () {
    return this.sentenceClozeNumber[this.currentSentenceId];
  };

  /**
   * Count the number of correct answers.
   *
   * @returns {Number} Points
   */
  GuessIt.prototype.getScore = function () {
    let self = this;
    let correct = 0;

    for (let i = 0; i < self.clozes.length; i++) {
      if (self.clozes[i].correct()) {
        correct++;
      }
      if (self.clozes[i].getUserAnswer() !== '') {
        //this.userAnswers[i] = self.clozes[i].getUserAnswer();
      }
    }

    return correct;
  };

  GuessIt.prototype.getTitle = function () {
    return H5P.createTitle((this.contentData.metadata && this.contentData.metadata.title) ? this.contentData.metadata.title : 'Fill In');
  };

  /**
   * Clear the user's answers
   */
  GuessIt.prototype.clearAnswers = function () {
    this.clozes.forEach(function (cloze) {
      cloze.setUserInput('');
      cloze.resetAriaLabel();
    });
  };

  /**
   * Checks if all has been answered.
   *
   * @returns {Boolean}
   */
  GuessIt.prototype.getAnswerGiven = function () {
    return this.answered || !this.hasClozes;
  };

  /**
   * Helps set focus the given input field.
   * @param {jQuery} $input
   */
  GuessIt.prototype.setFocus = function ($input) {
    setTimeout(function () {
      $input.focus();
    }, 1);
  };

  /**
   * Returns an object containing content of each cloze
   *
   * @returns {object} object containing content for each cloze
   */
  GuessIt.prototype.getCurrentState = function () {
    let state = {};
    state.originalQuestions = this.originalQuestions;
    state.sentencesGuessed = this.sentencesGuessed;
    state.sentenceResults = this.sentenceResults;
    state.wordsNotFound = this.wordsNotFound;
    state.nbSentencesGuessed = this.nbSentencesGuessed;
    state.totalRounds = this.totalRounds;
    state.nbSsolutionsViewed = this.nbSsolutionsViewed;
    state.totalTimeSpent = this.totalTimeSpent;
    if (this.params.playMode === 'availableSentences') {
      state.itemCountChoiceCompleted = this.itemCountChoiceCompleted;
      state.wordLengthChoiceCompleted = this.wordLengthChoiceCompleted;
      state.selectedWordLength = this.selectedWordLength;
      state.selectedItemCount = this.selectedItemCount;
      state.selectedQuestionIndices = this.selectedQuestionIndices;
    }
    return state;
  };

  /**
   * Sets answers to current user state
   */
  GuessIt.prototype.setH5PUserState = function () {
    let isValidState = (this.previousState !== undefined
      && Object.keys(this.previousState).length !== 0);

    // Check that stored user state is valid
    if (!isValidState) {
      return;
    }
    if (this.params.playMode !== 'userSentence' || !this.learnerQuestion) {
      this.originalQuestions = ContentUtils.toQuestionArray(
        this.previousState.originalQuestions
      );
      if (this.params.wordle) {
        normalizeWordleQuestions(this.originalQuestions);
      }
      else {
        ContentUtils.normalizeSentenceQuestions(this.originalQuestions);
      }
    }
    this.sentencesGuessed = this.previousState.sentencesGuessed || [];
    this.wordsNotFound = this.previousState.wordsNotFound || [];
    this.sentenceResults = Array.isArray(this.previousState.sentenceResults) ?
      this.previousState.sentenceResults :
      this.sentencesGuessed.map(function (questionId) {
        return {
          questionId: questionId,
          guessed: true
        };
      });
    this.nbSentencesGuessed = this.previousState.nbSentencesGuessed;
    this.totalRounds = this.previousState.totalRounds;
    this.nbSsolutionsViewed = this.previousState.nbSsolutionsViewed;
    this.totalTimeSpent = this.previousState.totalTimeSpent;
  };

  /**
   * Disables any active input. Useful for freezing the task and dis-allowing
   * modification of wrong answers.
   */
  GuessIt.prototype.disableInput = function () {
    this.$questions.find('input').attr('disabled', true);
  };
  /**
   * Generate xAPI object definition used in xAPI statements.
   * @return {Object}
   */
  /*
  GuessIt.prototype.getxAPIDefinition = function () {
    var definition = {};
    definition.description = {
      'en-US': this.params.description
    };
    definition.type = 'http://adlnet.gov/expapi/activities/cmi.interaction';
    definition.interactionType = 'fill-in';
    return definition;
  };
*/
  GuessIt.prototype.eventCompleted = function () {
    // Create and trigger xAPI event 'completed'
    let completedEvent = this.createXAPIEventTemplate('completed');
    completedEvent.setScoredResult(1, 1, this, true, true);
    completedEvent.data.statement.result.duration = 'PT' + (Math.round(this.timer.getTime() / 10) / 100) + 'S';
    this.trigger(completedEvent);
  };

  GuessIt.prototype.addTip = function (tip, question) {
    let self = this;
    let tipLabel = self.params.tipLabel;
    if (tip !== undefined && tip.trim().length > 0) {
      question.addClass('has-tip')
        .prepend(H5P.JoubelUI.createTip(tip, {
          tipLabel: tipLabel
        }));
    }
    // Remove default bubble & shadow elements from the default H5P tip button since they are not used.
    question.find('.h5p-icon-speech-bubble, .h5p-icon-shadow').remove();
  };

  GuessIt.prototype.addAudio = function (sound, question, hidden) {
    let self = this;
    if (sound !== undefined) {
      let $audioWrapper = $('<div>', {
        'class': 'h5p-guessit-audio-wrapper'
      });
      if (hidden) {
        $audioWrapper.addClass('hidden');
      }
      let audioDefaults = {
        files: sound,
        audioNotSupported: self.params.audioNotSupported
      };
      let audio = new H5P.Audio(audioDefaults, self.contentId);
      audio.attach($audioWrapper);
      // Prepend potential audio buttons to the sentence input fields.
      question.prepend($audioWrapper);
    }
  };

  GuessIt.idCounter = 0;

  return GuessIt;
})(H5P.jQuery, H5P.Question);
