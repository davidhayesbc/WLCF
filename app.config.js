const clientId = /^[0-9]+-[A-Za-z0-9_-]+[.]apps[.]googleusercontent[.]com$/;

module.exports = ({ config }) => {
  const web = process.env.EXPO_PUBLIC_WLCF_GOOGLE_WEB_CLIENT_ID;
  const ios = process.env.EXPO_PUBLIC_WLCF_GOOGLE_IOS_CLIENT_ID;
  if ((web && !clientId.test(web)) || (ios && !clientId.test(ios))) {
    throw new Error('Invalid WLCF OAuth client ID; use the Google Cloud Client ID, never a secret');
  }
  if (ios && !web) throw new Error('The iOS sign-in preview also needs the Web OAuth client ID');
  if (!ios) return config;
  return {
    ...config,
    plugins: [
      ...(config.plugins ?? []),
      ['@react-native-google-signin/google-signin', { iosUrlScheme: ios.split('.').reverse().join('.') }],
    ],
  };
};
