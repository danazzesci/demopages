(() => {
  const buttons = [...document.querySelectorAll('[data-feature-subscribe]')];
  const status = document.querySelector('#feature-subscribe-status');
  if (!buttons.length || !status) return;
  let sdk = window.DanFeatureNotifications;
  const message = text => { status.textContent = text; };
  function refresh() {
    const subscribed = !!sdk?.User.PushSubscription.optedIn;
    buttons.forEach(button => {
      button.textContent = subscribed ? 'Subscribed' : 'Subscribe';
      button.disabled = subscribed;
    });
    if (subscribed) message('You’re subscribed to browser updates when new features are posted.');
  }
  function connect(instance) {
    sdk = instance;
    sdk.User.PushSubscription.addEventListener('change', refresh);
    sdk.Notifications.addEventListener('permissionChange', refresh);
    refresh();
  }
  document.addEventListener('features:notifications-ready', () => connect(window.DanFeatureNotifications), {once:true});
  if (sdk) connect(sdk);
  buttons.forEach(button => button.addEventListener('click', async () => {
    if (!sdk) {
      message('Browser subscriptions are still loading. Try again in a moment, or use the RSS feed below.');
      return;
    }
    if (!sdk.Notifications.isPushSupported()) {
      message('Browser updates aren’t available here. On iPhone or iPad, add this site to your Home Screen and open it there to subscribe. You can also follow the RSS feed.');
      return;
    }
    if (window.Notification?.permission === 'denied') {
      message('Notifications are blocked for this site. Allow them in your browser’s site settings, then select Subscribe again.');
      return;
    }
    button.disabled = true;
    try {
      if (sdk.Notifications.permission) await sdk.User.PushSubscription.optIn();
      else await sdk.Slidedown.promptPush({ force: true });
      if (!sdk.User.PushSubscription.optedIn) message('Choose Allow in the subscription prompts to receive new feature updates.');
    } catch {
      message('Subscription couldn’t start. Please try again, or follow the RSS feed.');
    } finally { refresh(); }
  }));
})();
