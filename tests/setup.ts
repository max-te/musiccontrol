import '@testing-library/jest-dom/vitest';

// Tests assert German UI strings; jsdom's navigator.language is en-US.
localStorage.setItem('mc.locale', 'de');
