// Junta classes CSS, ignorando valores falsos: cx('a', cond && 'b').
export const cx = (...classes) => classes.filter(Boolean).join(' ');
