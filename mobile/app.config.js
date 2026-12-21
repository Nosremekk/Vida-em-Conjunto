const baseConfig = require('./app.json');

module.exports = () => {
  const baseUrl = process.env.EXPO_PUBLIC_BASE_URL || '';
  return {
    ...baseConfig.expo,
    experiments: {
      ...(baseConfig.expo.experiments || {}),
      ...(baseUrl ? { baseUrl } : {}),
    },
  };
};
