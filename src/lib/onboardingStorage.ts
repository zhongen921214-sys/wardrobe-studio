const ONBOARDING_COMPLETED_KEY = 'wardrobe-studio:onboarding-v1-completed';

export function hasCompletedOnboarding(): boolean {
  try {
    return window.localStorage.getItem(ONBOARDING_COMPLETED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markOnboardingCompleted(): void {
  try {
    window.localStorage.setItem(ONBOARDING_COMPLETED_KEY, '1');
  } catch {
    // 忽略無痕模式或儲存限制錯誤
  }
}

export function resetOnboardingCompleted(): void {
  try {
    window.localStorage.removeItem(ONBOARDING_COMPLETED_KEY);
  } catch {
    // 忽略無痕模式或儲存限制錯誤
  }
}
