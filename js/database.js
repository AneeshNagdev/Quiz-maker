// Firestore Database Logic

const SAVE_PROMPT_DISCARD = Symbol('discard');

function showSavePrompt(promptMsg, suggestedName, allowDiscard = false) {
    return new Promise((resolve) => {
        if (!elements.savePromptModal) return resolve(null);
        
        document.getElementById('save-prompt-subtitle').textContent = promptMsg;
        elements.saveQuizNameInput.value = suggestedName;
        if (elements.discardSaveBtn) {
            elements.discardSaveBtn.classList.toggle('hidden', !allowDiscard);
        }
        elements.savePromptModal.classList.remove('hidden');
        elements.saveQuizNameInput.focus();

        const cleanup = () => {
            elements.confirmSaveBtn.removeEventListener('click', onConfirm);
            elements.cancelSaveBtn.removeEventListener('click', onCancel);
            if (elements.discardSaveBtn) {
                elements.discardSaveBtn.removeEventListener('click', onDiscard);
            }
            elements.savePromptModal.classList.add('hidden');
        };

        const onConfirm = () => {
            cleanup();
            resolve(elements.saveQuizNameInput.value.trim() || suggestedName);
        };

        const onDiscard = () => {
            cleanup();
            resolve(SAVE_PROMPT_DISCARD);
        };

        const onCancel = () => {
            cleanup();
            resolve(null);
        };

        elements.confirmSaveBtn.addEventListener('click', onConfirm);
        elements.cancelSaveBtn.addEventListener('click', onCancel);
        if (elements.discardSaveBtn && allowDiscard) {
            elements.discardSaveBtn.addEventListener('click', onDiscard);
        }
    });
}

async function saveQuizToCloud(isAutoSave = false) {
    if (!state.user) {
        if (elements.authRequiredModal) {
            elements.authRequiredModal.classList.remove('hidden');
        } else {
            showToast("You must be logged in to save quizzes.", "error");
        }
        return false;
    }

    if (!state.quizData || state.quizData.length === 0) return false;

    try {
        let suggestedName = state.currentCloudQuizName || `Quiz ${new Date().toLocaleDateString()}`;
        if (!state.currentCloudQuizName && state.quizData.length > 0 && state.quizData[0].question) {
            // Try to extract a meaningful topic from the first question
            const firstQ = state.quizData[0].question;
            const words = firstQ.split(' ').slice(0, 4).join(' ').replace(/[^a-zA-Z0-9 ]/g, "");
            if (words.length > 3) {
                suggestedName = `${words}... (${new Date().toLocaleDateString()})`;
            }
        }

        let quizName = state.currentCloudQuizName || suggestedName;
        if (!state.currentCloudQuizId || isAutoSave) {
            const promptMsg = isAutoSave 
                ? "You are starting a new quiz. Enter a name to save your current progress first:"
                : "Enter a name for this quiz:";
                
            quizName = await showSavePrompt(promptMsg, suggestedName, isAutoSave);
            if (quizName === SAVE_PROMPT_DISCARD) return 'discard';
            if (quizName === null) return null; // User cancelled
        }

        if (elements.saveCloudBtn) {
            elements.saveCloudBtn.textContent = 'Saving...';
            elements.saveCloudBtn.disabled = true;
        }

        const quizzesRef = db.collection('users').doc(state.user.uid).collection('quizzes');
        const finalName = quizName || suggestedName;
        let attemptsToSave = state.attempts || 0;

        if (state.currentCloudQuizId) {
            const existingDocRef = quizzesRef.doc(state.currentCloudQuizId);
            const existingSnap = await existingDocRef.get();
            if (existingSnap.exists) {
                const existingAttempts = typeof existingSnap.data().attempts === 'number' ? existingSnap.data().attempts : 0;
                attemptsToSave = Math.max(existingAttempts, attemptsToSave);
                await existingDocRef.update({
                    name: finalName,
                    data: JSON.stringify(state.quizData),
                    attempts: attemptsToSave,
                    timestamp: firebase.firestore.FieldValue.serverTimestamp()
                });
            } else {
                const docRef = await quizzesRef.add({
                    name: finalName,
                    data: JSON.stringify(state.quizData),
                    attempts: attemptsToSave,
                    timestamp: firebase.firestore.FieldValue.serverTimestamp()
                });
                state.currentCloudQuizId = docRef.id;
            }
        } else {
            const docRef = await quizzesRef.add({
                name: finalName,
                data: JSON.stringify(state.quizData),
                attempts: attemptsToSave,
                timestamp: firebase.firestore.FieldValue.serverTimestamp()
            });
            state.currentCloudQuizId = docRef.id;
        }

        state.currentCloudQuizName = finalName;
        state.attempts = attemptsToSave;
        if (elements.attemptsCountVal) {
            elements.attemptsCountVal.textContent = state.attempts;
        }

        if (elements.saveCloudBtn) elements.saveCloudBtn.textContent = 'Saved!';
        
        state.hasSaved = true; // Mark as saved
        showToast("Quiz saved successfully!", "success");

        // Refresh the quiz list
        loadUserQuizzes();
        
        setTimeout(() => {
            if (elements.saveCloudBtn) {
                elements.saveCloudBtn.textContent = 'Save Progress to Cloud';
                elements.saveCloudBtn.disabled = false;
            }
        }, 2000);

        return true;
    } catch (error) {
        console.error("Error saving quiz:", error);
        showToast("Failed to save quiz.", "error");
        if (elements.saveCloudBtn) {
            elements.saveCloudBtn.textContent = 'Save Progress to Cloud';
            elements.saveCloudBtn.disabled = false;
        }
        return false;
    }
}
let quizzesUnsubscribe = null;

function loadUserQuizzes() {
    if (!state.user) {
        closeQuizContextMenu();
        if (quizzesUnsubscribe) {
            quizzesUnsubscribe();
            quizzesUnsubscribe = null;
        }
        return;
    }

    if (quizzesUnsubscribe) {
        // Already listening
        return;
    }

    elements.savedQuizzesList.innerHTML = '<p class="text-sm text-muted">Loading...</p>';
    
    quizzesUnsubscribe = db.collection('users').doc(state.user.uid).collection('quizzes')
        .orderBy('timestamp', 'desc')
        .onSnapshot((snapshot) => {
            if (snapshot.empty) {
                elements.savedQuizzesList.innerHTML = '<p class="text-sm text-muted">No saved quizzes found.</p>';
                return;
            }

            closeQuizContextMenu();
            elements.savedQuizzesList.innerHTML = '';
            
            snapshot.forEach(doc => {
                const quiz = doc.data({ serverTimestamps: 'estimate' });
                const quizName = quiz.name || 'Saved Quiz';
                const dateStr = quiz.timestamp ? quiz.timestamp.toDate().toLocaleDateString() : 'Unknown date';

                const item = document.createElement('div');
                item.className = 'saved-quiz-item mt-2';

                const btn = document.createElement('button');
                btn.className = 'btn secondary-btn text-left saved-quiz-btn';

                const content = document.createElement('div');
                content.style.display = 'flex';
                content.style.justifyContent = 'space-between';
                content.style.alignItems = 'center';
                content.style.width = '100%';
                content.style.gap = '0.5rem';

                const nameSpan = document.createElement('span');
                nameSpan.className = 'saved-quiz-name';
                nameSpan.textContent = quizName;

                const dateSpan = document.createElement('span');
                dateSpan.className = 'saved-quiz-date';
                dateSpan.style.fontSize = '0.8rem';
                dateSpan.style.opacity = '0.7';
                dateSpan.textContent = dateStr;

                content.appendChild(nameSpan);
                content.appendChild(dateSpan);
                btn.appendChild(content);
                btn.onclick = () => loadQuizFromCloud(quiz.data, doc.id, quiz);

                const menuBtn = document.createElement('button');
                menuBtn.type = 'button';
                menuBtn.className = 'quiz-menu-btn';
                menuBtn.title = 'Quiz options';
                menuBtn.setAttribute('aria-label', `Options for ${quizName}`);
                menuBtn.innerHTML = `
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                        <circle cx="12" cy="5" r="2"></circle>
                        <circle cx="12" cy="12" r="2"></circle>
                        <circle cx="12" cy="19" r="2"></circle>
                    </svg>
                `;
                menuBtn.onclick = (e) => {
                    e.stopPropagation();
                    openQuizContextMenu(doc.id, quizName, menuBtn);
                };

                item.appendChild(btn);
                item.appendChild(menuBtn);
                elements.savedQuizzesList.appendChild(item);
            });

            if (typeof handleSearchQuiz === 'function' && elements.searchQuizInput && elements.searchQuizInput.value) {
                handleSearchQuiz();
            }
        }, (error) => {
            console.error("Error loading quizzes:", error);
            elements.savedQuizzesList.innerHTML = '<p class="text-sm" style="color:var(--incorrect-border)">Error loading quizzes.</p>';
        });
}

function loadQuizFromCloud(jsonString, docId = null, quizMeta = null) {
    try {
        const data = JSON.parse(jsonString);
        state.originalData = typeof resetQuizQuestions === 'function' ? resetQuizQuestions(data) : JSON.parse(JSON.stringify(data));
        
        // Since we already shuffled and processed it when they originally played it,
        // we can just load it straight in to preserve their exact layout and answers.
        state.quizData = data;
        state.currentQuestionIndex = 0;
        state.score = data.filter(q => q.isCorrect).length;
        state.isReviewMode = false;
        state.isRetryIncorrect = false;
        state.hasSaved = true;
        state.currentCloudQuizId = docId;
        state.currentCloudQuizName = quizMeta && quizMeta.name ? quizMeta.name : null;

        const isCompleted = Array.isArray(data) && data.length > 0 && data.every(q => q.userAnswer);
        const savedAttempts = quizMeta && typeof quizMeta.attempts === 'number' ? quizMeta.attempts : 0;
        state.attempts = savedAttempts > 0 ? savedAttempts : (isCompleted ? 1 : 0);
        state.attemptCountedForRun = isCompleted;
        
        // Rebuild grid
        elements.questionGrid.innerHTML = '';
        state.quizData.forEach((q, index) => {
            const btn = document.createElement('button');
            btn.className = 'nav-btn';
            btn.innerHTML = `
                <span class="nav-num">${index + 1}</span>
                <span class="nav-status">--</span>
            `;
            btn.onclick = () => {
                saveCurrentHighlights();
                state.currentQuestionIndex = index;
                renderQuestion();
            };
            elements.questionGrid.appendChild(btn);
        });
        
        elements.uploadError.classList.add('hidden');
        elements.totalQuestions.textContent = state.quizData.length;
        elements.qTotal.textContent = state.quizData.length;
        elements.scoreContainer.classList.remove('hidden');
        
        updateScoreDisplay();
        switchView('quiz');
        renderQuestion();
        if (typeof closeMobileSidebar === 'function') {
            closeMobileSidebar();
        }
        
    } catch (e) {
        console.error("Error parsing cloud quiz data:", e);
        showError("Corrupt quiz data found in cloud.");
    }
}

function showDeleteQuizPrompt(quizName) {
    return new Promise((resolve) => {
        if (!elements.deleteQuizModal || !elements.confirmDeleteQuizBtn || !elements.cancelDeleteQuizBtn) {
            return resolve(false);
        }

        if (elements.deleteQuizSubtitle) {
            elements.deleteQuizSubtitle.textContent = `Are you sure you want to delete "${quizName || 'this quiz'}"?`;
        }
        elements.deleteQuizModal.classList.remove('hidden');

        const cleanup = () => {
            elements.confirmDeleteQuizBtn.removeEventListener('click', onConfirm);
            elements.cancelDeleteQuizBtn.removeEventListener('click', onCancel);
            elements.deleteQuizModal.removeEventListener('click', onBackdropClick);
            document.removeEventListener('keydown', onKeyDown);
            elements.deleteQuizModal.classList.add('hidden');
        };

        const onConfirm = () => {
            cleanup();
            resolve(true);
        };

        const onCancel = () => {
            cleanup();
            resolve(false);
        };

        const onBackdropClick = (e) => {
            if (e.target === elements.deleteQuizModal) {
                onCancel();
            }
        };

        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                onCancel();
            }
        };

        elements.confirmDeleteQuizBtn.addEventListener('click', onConfirm);
        elements.cancelDeleteQuizBtn.addEventListener('click', onCancel);
        elements.deleteQuizModal.addEventListener('click', onBackdropClick);
        document.addEventListener('keydown', onKeyDown);
    });
}

async function deleteQuizFromCloud(docId, quizName) {
    if (!state.user || !docId) return;

    const confirmed = await showDeleteQuizPrompt(quizName);
    if (!confirmed) return;

    try {
        await db.collection('users').doc(state.user.uid).collection('quizzes').doc(docId).delete();
        if (state.currentCloudQuizId === docId) {
            state.currentCloudQuizId = null;
            state.currentCloudQuizName = null;
            state.hasSaved = false;
        }
        showToast("Quiz deleted.", "success");
    } catch (error) {
        console.error("Error deleting quiz:", error);
        showToast("Failed to delete quiz.", "error");
    }
}

let activeContextMenuTarget = null;
let activeContextMenuBtn = null;

function closeQuizContextMenu() {
    if (elements.quizContextMenu) {
        elements.quizContextMenu.classList.add('hidden');
    }
    if (activeContextMenuBtn) {
        activeContextMenuBtn.classList.remove('active');
        activeContextMenuBtn = null;
    }
    activeContextMenuTarget = null;
}

function openQuizContextMenu(docId, quizName, anchorBtn) {
    if (!elements.quizContextMenu) return;

    if (activeContextMenuBtn === anchorBtn && !elements.quizContextMenu.classList.contains('hidden')) {
        closeQuizContextMenu();
        return;
    }

    closeQuizContextMenu();
    activeContextMenuTarget = { docId, quizName };
    activeContextMenuBtn = anchorBtn;
    anchorBtn.classList.add('active');

    const menu = elements.quizContextMenu;
    menu.classList.remove('hidden');

    const rect = anchorBtn.getBoundingClientRect();
    const menuWidth = menu.offsetWidth || 150;
    const menuHeight = menu.offsetHeight || 88;
    const padding = 8;

    let left = rect.right + 6;
    if (left + menuWidth > window.innerWidth - padding) {
        left = Math.max(padding, rect.right - menuWidth);
    }

    let top = rect.top;
    if (top + menuHeight > window.innerHeight - padding) {
        top = Math.max(padding, rect.bottom - menuHeight);
    }

    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
}

function showRenameQuizPrompt(currentName) {
    return new Promise((resolve) => {
        if (!elements.renameQuizModal || !elements.renameQuizInput || !elements.confirmRenameQuizBtn || !elements.cancelRenameQuizBtn) {
            return resolve(null);
        }

        elements.renameQuizInput.value = currentName || '';
        elements.renameQuizModal.classList.remove('hidden');
        elements.renameQuizInput.focus();
        elements.renameQuizInput.select();

        const cleanup = () => {
            elements.confirmRenameQuizBtn.removeEventListener('click', onConfirm);
            elements.cancelRenameQuizBtn.removeEventListener('click', onCancel);
            elements.renameQuizModal.removeEventListener('click', onBackdropClick);
            elements.renameQuizInput.removeEventListener('keydown', onInputKeyDown);
            document.removeEventListener('keydown', onDocKeyDown);
            elements.renameQuizModal.classList.add('hidden');
        };

        const onConfirm = () => {
            const trimmed = elements.renameQuizInput.value.trim();
            cleanup();
            resolve(trimmed || null);
        };

        const onCancel = () => {
            cleanup();
            resolve(null);
        };

        const onBackdropClick = (e) => {
            if (e.target === elements.renameQuizModal) {
                onCancel();
            }
        };

        const onInputKeyDown = (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                onConfirm();
            }
        };

        const onDocKeyDown = (e) => {
            if (e.key === 'Escape') {
                onCancel();
            }
        };

        elements.confirmRenameQuizBtn.addEventListener('click', onConfirm);
        elements.cancelRenameQuizBtn.addEventListener('click', onCancel);
        elements.renameQuizModal.addEventListener('click', onBackdropClick);
        elements.renameQuizInput.addEventListener('keydown', onInputKeyDown);
        document.addEventListener('keydown', onDocKeyDown);
    });
}

async function renameQuizInCloud(docId, currentName) {
    if (!state.user || !docId) return;

    const newName = await showRenameQuizPrompt(currentName);
    if (!newName || newName === currentName) return;

    try {
        await db.collection('users').doc(state.user.uid).collection('quizzes').doc(docId).update({
            name: newName
        });
        if (state.currentCloudQuizId === docId) {
            state.currentCloudQuizName = newName;
        }
        showToast("Quiz renamed.", "success");
    } catch (error) {
        console.error("Error renaming quiz:", error);
        showToast("Failed to rename quiz.", "error");
    }
}

document.addEventListener('DOMContentLoaded', () => {
    if (elements.quizMenuRenameBtn) {
        elements.quizMenuRenameBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const target = activeContextMenuTarget;
            closeQuizContextMenu();
            if (target) renameQuizInCloud(target.docId, target.quizName);
        });
    }

    if (elements.quizMenuDeleteBtn) {
        elements.quizMenuDeleteBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const target = activeContextMenuTarget;
            closeQuizContextMenu();
            if (target) deleteQuizFromCloud(target.docId, target.quizName);
        });
    }

    document.addEventListener('click', (e) => {
        if (elements.quizContextMenu && !elements.quizContextMenu.classList.contains('hidden')) {
            if (!elements.quizContextMenu.contains(e.target)) {
                closeQuizContextMenu();
            }
        }
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && elements.quizContextMenu && !elements.quizContextMenu.classList.contains('hidden')) {
            closeQuizContextMenu();
        }
    });

    const sidebarMiddle = document.querySelector('.sidebar-middle');
    if (sidebarMiddle) {
        sidebarMiddle.addEventListener('scroll', closeQuizContextMenu);
    }
});
