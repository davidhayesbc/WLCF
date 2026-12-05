const { withMainActivity } = require('expo/config-plugins');

const queue = 'ca.whistlerlakes.wlcf.sandbox.LakeFileInbox';
function wireLakeFileIntent(source) {
  if (source.includes(queue)) return source;
  const anchor = '    super.onCreate(null)';
  if (source.split(anchor).length !== 2 || /fun onNewIntent\s*\(/.test(source)) {
    throw new Error('Unexpected Expo MainActivity template: check lake-file intent delivery.');
  }
  return source.replace(anchor, `    ${queue}.offer(intent)
${anchor}`).replace(`${anchor}
  }`, `${anchor}
  }

  override fun onNewIntent(intent: android.content.Intent) {
    ${queue}.offer(intent)
    super.onNewIntent(intent)
  }`);
}

module.exports = config => withMainActivity(config, config => {
  if (config.modResults.language !== 'kt') throw new Error('Expected Kotlin MainActivity.');
  config.modResults.contents = wireLakeFileIntent(config.modResults.contents);
  return config;
});
module.exports.wireLakeFileIntent = wireLakeFileIntent;
